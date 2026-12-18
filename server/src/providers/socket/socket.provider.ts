import type http from 'node:http';
import jwt from 'jsonwebtoken';
import type { Server, Socket } from 'socket.io';
import {
  USER_ROLES,
  type DashboardInvalidatePayload,
  type EventUpdatedPayload,
  type NotificationNewPayload,
  type ServerToClientEvents,
  type SubmissionUpdatedPayload,
  type UserRole,
} from '@qms/shared';
import { loadEnv, type ServerEnv } from '../../config/env.js';
import type { AccessTokenPayload } from '../../middlewares/auth.middleware.js';
import { UserModel } from '../../modules/users/user.model.js';

interface SocketData {
  userId: string;
  role: UserRole;
  facultyId: string | null;
}

type QmsSocketServer = Server<
  Record<string, never>,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

type QmsSocket = Socket<
  Record<string, never>,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

const HANDSHAKE_AUTH_ERROR_AR = 'انتهت صلاحية الجلسة أو تم تعطيل الحساب';

let activeSocketServer: QmsSocketServer | null = null;

function extractHandshakeToken(socket: QmsSocket): string | null {
  const rawToken = socket.handshake.auth?.token;
  if (typeof rawToken !== 'string') {
    return null;
  }
  const trimmed = rawToken.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function authenticateSocketHandshake(
  socket: QmsSocket,
  env: ServerEnv,
): Promise<SocketData> {
  const token = extractHandshakeToken(socket);
  if (!token) {
    throw new Error(HANDSHAKE_AUTH_ERROR_AR);
  }

  let decoded: AccessTokenPayload;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  } catch {
    throw new Error(HANDSHAKE_AUTH_ERROR_AR);
  }

  if (decoded.type !== 'access' || !decoded.sub) {
    throw new Error(HANDSHAKE_AUTH_ERROR_AR);
  }

  const user = await UserModel.findById(decoded.sub)
    .select('role facultyId isActive tokenVersion')
    .lean();

  if (!user || !user.isActive || user.tokenVersion !== decoded.tokenVersion) {
    throw new Error(HANDSHAKE_AUTH_ERROR_AR);
  }

  return {
    userId: user._id.toHexString(),
    role: user.role as UserRole,
    facultyId: user.facultyId ? user.facultyId.toString() : null,
  };
}

function joinAuthorizedRooms(socket: QmsSocket): void {
  const { userId, role, facultyId } = socket.data;
  void socket.join(`user:${userId}`);
  void socket.join(`role:${role}`);

  if (role === USER_ROLES.FACULTY_UNIT_DIRECTOR && facultyId) {
    void socket.join(`faculty:${facultyId}`);
  }
}

export async function initSocketServer(
  httpServer: http.Server,
  env: ServerEnv = loadEnv(),
): Promise<QmsSocketServer> {
  const { Server: SocketIOServer } = await import('socket.io');
  const io: QmsSocketServer = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CLIENT_URL,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    void authenticateSocketHandshake(socket, env)
      .then((socketData) => {
        socket.data = socketData;
        next();
      })
      .catch((err: unknown) => {
        const message =
          err instanceof Error && err.message
            ? err.message
            : HANDSHAKE_AUTH_ERROR_AR;
        next(new Error(message));
      });
  });

  io.on('connection', (socket) => {
    joinAuthorizedRooms(socket);
  });

  activeSocketServer = io;
  return io;
}

export function getSocketServer(): QmsSocketServer | null {
  return activeSocketServer;
}

export async function closeSocketServer(): Promise<void> {
  if (!activeSocketServer) {
    return;
  }
  const io = activeSocketServer;
  activeSocketServer = null;
  await io.close();
}

export const SocketProvider = {
  isSocketServerActive(): boolean {
    return activeSocketServer !== null;
  },

  emitNotificationNew(
    recipientUserId: string,
    payload: NotificationNewPayload,
  ): void {
    activeSocketServer
      ?.to(`user:${recipientUserId}`)
      .emit('notification:new', payload);
  },

  emitSubmissionUpdated(params: {
    payload: SubmissionUpdatedPayload;
    isVisibleToUnits: boolean;
    assignedReviewerId?: string | null;
  }): void {
    if (!activeSocketServer) return;

    const rooms = [`role:${USER_ROLES.CENTER_ADMIN}`];
    if (params.isVisibleToUnits) {
      rooms.push(`faculty:${params.payload.facultyId}`);
      if (params.assignedReviewerId) {
        rooms.push(`user:${params.assignedReviewerId}`);
      }
    }

    activeSocketServer
      .to(rooms)
      .emit('submission:updated', params.payload);
  },

  emitEventUpdated(params: {
    payload: EventUpdatedPayload;
    targetedFacultyIds: readonly string[];
    assignedReviewerIds: readonly string[];
    visibilityTransitionedToHidden?: boolean;
  }): void {
    if (!activeSocketServer) return;

    const rooms = new Set<string>([`role:${USER_ROLES.CENTER_ADMIN}`]);
    const notifyUnits =
      params.payload.isVisibleToUnits ||
      params.visibilityTransitionedToHidden === true;

    if (notifyUnits) {
      for (const facultyId of params.targetedFacultyIds) {
        rooms.add(`faculty:${facultyId}`);
      }
      for (const reviewerId of params.assignedReviewerIds) {
        rooms.add(`user:${reviewerId}`);
      }
    }

    activeSocketServer
      .to([...rooms])
      .emit('event:updated', params.payload);
  },

  emitDashboardInvalidate(params: {
    payload: DashboardInvalidatePayload;
    isVisibleToUnits: boolean;
  }): void {
    if (!activeSocketServer) return;

    const rooms = [`role:${USER_ROLES.CENTER_ADMIN}`];
    if (params.isVisibleToUnits && params.payload.facultyId) {
      rooms.push(`faculty:${params.payload.facultyId}`);
    }

    activeSocketServer
      .to(rooms)
      .emit('dashboard:invalidate', params.payload);
  },

  emitAuthSessionRevoked(userId: string, reasonAr: string): void {
    if (!activeSocketServer) return;

    const room = `user:${userId}`;
    const io = activeSocketServer;
    io.to(room).emit('auth:session_revoked', { reasonAr });

    // Defer socket disconnect briefly so the client receives auth:session_revoked first.
    const disconnectTimer = setTimeout(() => {
      io.in(room).disconnectSockets(true);
    }, 150);
    disconnectTimer.unref();
  },
};
