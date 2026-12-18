import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import mongoose from 'mongoose';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_STATUSES,
  USER_ROLES,
  isJobTitleValidForRole,
  type CreateUserInput,
  type ResetUserPasswordInput,
  type UpdateUserInput,
  type UpdateUserStatusInput,
  type UserDto,
  type UserJobTitleAr,
  type UserListQuery,
  type UserRole,
} from '@qms/shared';
import {
  invalidateActorCache,
  type AuthenticatedActor,
} from '../../middlewares/auth.middleware.js';
import { SocketProvider } from '../../providers/socket/socket.provider.js';
import { buildPaginationMeta, type PaginationMeta } from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import { FacultyModel } from '../hierarchy/faculty.model.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { mapUserToDto, type UserMapperInput } from './user.mapper.js';
import { UserModel } from './user.model.js';

const BCRYPT_ROUNDS = 10;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function assertActiveFacultyExists(facultyId: string): Promise<void> {
  const exists = await FacultyModel.exists({ _id: facultyId, isActive: true });
  if (!exists) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'الكلية المختارة غير موجودة أو غير نشطة.',
      fieldErrors: {
        facultyId: ['الكلية المختارة غير موجودة أو غير نشطة.'],
      },
    });
  }
}

interface FlaggedReviewerSubmission {
  submissionId: mongoose.Types.ObjectId;
  eventId: mongoose.Types.ObjectId;
}

async function flagActiveReviewerSubmissions(
  reviewerObjectId: mongoose.Types.ObjectId,
): Promise<FlaggedReviewerSubmission[]> {
  if (mongoose.connection.readyState !== 1) {
    return [];
  }
  const collection = mongoose.connection.collection('submissions');
  const affected = await collection
    .find(
      {
        assignedReviewerId: reviewerObjectId,
        status: SUBMISSION_STATUSES.UNDER_REVIEW,
      },
      { projection: { _id: 1, eventId: 1 } },
    )
    .toArray();

  if (affected.length === 0) {
    return [];
  }

  await collection.updateMany(
    {
      _id: { $in: affected.map((doc) => doc._id) },
    },
    { $set: { requiresReviewerReassignment: true } },
  );

  return affected.map((doc) => ({
    submissionId: doc._id as mongoose.Types.ObjectId,
    eventId: doc.eventId as mongoose.Types.ObjectId,
  }));
}

async function resolveValidatedUserRoleState(params: {
  currentRole: UserRole;
  currentJobTitle: UserJobTitleAr;
  currentFacultyId: string | null;
  input: UpdateUserInput;
}): Promise<{
  nextRole: UserRole;
  nextJobTitle: UserJobTitleAr;
  nextFacultyId: string | null;
  roleOrScopeChanged: boolean;
}> {
  const nextRole = (params.input.role ?? params.currentRole) as UserRole;
  const nextJobTitle = (params.input.jobTitleAr ??
    params.currentJobTitle) as UserJobTitleAr;
  const nextFacultyId =
    nextRole === USER_ROLES.FACULTY_UNIT_DIRECTOR
      ? params.input.facultyId !== undefined
        ? params.input.facultyId
        : params.currentFacultyId
      : null;

  if (!isJobTitleValidForRole(nextRole, nextJobTitle)) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'المسمى الوظيفي لا يتوافق مع الدور الوظيفي المختار.',
      fieldErrors: {
        jobTitleAr: ['المسمى الوظيفي لا يتوافق مع الدور الوظيفي المختار.'],
      },
    });
  }

  if (nextRole === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    if (!nextFacultyId) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'يجب تعيين كلية نشطة لحساب مدير وحدة الجودة بالكلية.',
        fieldErrors: {
          facultyId: ['يجب تعيين كلية نشطة لحساب مدير وحدة الجودة بالكلية.'],
        },
      });
    }
    await assertActiveFacultyExists(nextFacultyId);
  }

  return {
    nextRole,
    nextJobTitle,
    nextFacultyId,
    roleOrScopeChanged:
      params.currentRole !== nextRole ||
      params.currentFacultyId !== nextFacultyId,
  };
}

export class UsersService {
  static async listUsers(
    actor: AuthenticatedActor,
    query: UserListQuery,
  ): Promise<{ items: UserDto[]; meta: PaginationMeta }> {
    const filter: Record<string, unknown> = {};

    if (actor.role === USER_ROLES.CENTER_ADMIN) {
      if (query.role && query.role !== USER_ROLES.REVIEWER) {
        throw new AppError({
          statusCode: 403,
          code: API_ERROR_CODES.FORBIDDEN_ROLE,
          messageAr: 'تقتصر صلاحية إدارة المركز على استعراض حسابات المراجعين فقط.',
        });
      }
      filter.role = USER_ROLES.REVIEWER;
    } else if (query.role) {
      filter.role = query.role;
    }

    if (query.facultyId) {
      filter.facultyId = query.facultyId;
    }
    if (query.isActive !== undefined) {
      filter.isActive = query.isActive;
    }
    if (query.search) {
      const pattern = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ fullNameAr: pattern }, { email: pattern }];
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, total] = await Promise.all([
      UserModel.find(filter)
        .populate('facultyId', 'nameAr code')
        .sort({ isActive: -1, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<UserMapperInput[]>(),
      UserModel.countDocuments(filter),
    ]);

    return {
      items: docs.map(mapUserToDto),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  static async createUser(
    actor: AuthenticatedActor,
    input: CreateUserInput,
    req: Request,
  ): Promise<UserDto> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await UserModel.exists({ email: normalizedEmail });
    if (existing) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'البريد الإلكتروني مسجل مسبقاً لحساب آخر.',
        fieldErrors: {
          email: ['البريد الإلكتروني مسجل مسبقاً لحساب آخر.'],
        },
      });
    }

    if (input.role === USER_ROLES.FACULTY_UNIT_DIRECTOR && input.facultyId) {
      await assertActiveFacultyExists(input.facultyId);
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const created = await UserModel.create({
      fullNameAr: input.fullNameAr,
      email: normalizedEmail,
      passwordHash,
      role: input.role,
      jobTitleAr: input.jobTitleAr,
      facultyId:
        input.role === USER_ROLES.FACULTY_UNIT_DIRECTOR
          ? input.facultyId
          : null,
      isActive: true,
    });

    const populated = await UserModel.findById(created._id)
      .populate('facultyId', 'nameAr code')
      .lean<UserMapperInput | null>();

    const dto = mapUserToDto(populated ?? created);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'USER_CREATED',
      summaryAr: `تم إنشاء حساب جديد للمستخدم ${created.fullNameAr} بدور «${created.jobTitleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.USER,
      entityId: dto.id,
      facultyId: created.facultyId ?? null,
      afterState: dto as unknown as Record<string, unknown>,
      req,
    });

    return dto;
  }

  static async updateUser(
    actor: AuthenticatedActor,
    userId: string,
    input: UpdateUserInput,
    req: Request,
  ): Promise<UserDto> {
    const user = await UserModel.findById(userId).populate(
      'facultyId',
      'nameAr code',
    );
    if (!user) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'المستخدم المطلوب غير موجود.',
      });
    }

    const beforeDto = mapUserToDto(user as unknown as UserMapperInput);
    const previousRole = user.role as UserRole;
    const previousFacultyId = user.facultyId
      ? (user.facultyId as { _id?: mongoose.Types.ObjectId })._id?.toHexString() ??
        user.facultyId.toString()
      : null;

    const { nextRole, nextJobTitle, nextFacultyId, roleOrScopeChanged } =
      await resolveValidatedUserRoleState({
        currentRole: previousRole,
        currentJobTitle: user.jobTitleAr as UserJobTitleAr,
        currentFacultyId: previousFacultyId,
        input,
      });

    if (input.fullNameAr !== undefined) {
      user.fullNameAr = input.fullNameAr;
    }
    user.role = nextRole;
    user.jobTitleAr = nextJobTitle;
    user.facultyId = nextFacultyId
      ? new mongoose.Types.ObjectId(nextFacultyId)
      : null;

    if (roleOrScopeChanged) {
      user.tokenVersion += 1;
      user.refreshTokenHash = null;
    user.set('refreshSessions', []);
    }

    await user.save();
    invalidateActorCache(user._id.toHexString());

    if (roleOrScopeChanged) {
      SocketProvider.emitAuthSessionRevoked(
        user._id.toHexString(),
        'تم إنهاء الجلسة نتيجة تعديل صلاحيات الحساب من قبل مسؤول النظام.',
      );
    }

    if (
      previousRole === USER_ROLES.REVIEWER &&
      nextRole !== USER_ROLES.REVIEWER
    ) {
      const flagged = await flagActiveReviewerSubmissions(user._id);
      await NotificationsService.notifyReviewerDeactivatedAlert({
        reviewerNameAr: user.fullNameAr,
        flaggedSubmissions: flagged,
      });
    }

    const populated = await UserModel.findById(user._id)
      .populate('facultyId', 'nameAr code')
      .lean<UserMapperInput | null>();

    const afterDto = mapUserToDto(
      populated ?? (user as unknown as UserMapperInput),
    );

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'USER_UPDATED',
      summaryAr: `تم تحديث بيانات حساب ${user.fullNameAr}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.USER,
      entityId: afterDto.id,
      facultyId: user.facultyId ?? null,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      afterState: afterDto as unknown as Record<string, unknown>,
      req,
    });

    return afterDto;
  }

  static async updateUserStatus(
    actor: AuthenticatedActor,
    userId: string,
    input: UpdateUserStatusInput,
    req: Request,
  ): Promise<UserDto> {
    if (actor.id === userId && !input.isActive) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'لا يمكنك تعطيل حسابك الشخصي أثناء تسجيل الدخول.',
      });
    }

    const user = await UserModel.findById(userId).populate(
      'facultyId',
      'nameAr code',
    );
    if (!user) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'المستخدم المطلوب غير موجود.',
      });
    }

    const beforeDto = mapUserToDto(user as unknown as UserMapperInput);
    const wasActive = user.isActive;
    user.isActive = input.isActive;

    let flagged: FlaggedReviewerSubmission[] = [];
    if (wasActive && !input.isActive) {
      user.tokenVersion += 1;
      user.refreshTokenHash = null;
    user.set('refreshSessions', []);
      if (user.role === USER_ROLES.REVIEWER) {
        flagged = await flagActiveReviewerSubmissions(user._id);
      }
    }

    await user.save();
    invalidateActorCache(user._id.toHexString());

    if (wasActive && !input.isActive) {
      SocketProvider.emitAuthSessionRevoked(
        user._id.toHexString(),
        'تم إنهاء الجلسة من قبل مسؤول النظام',
      );
      if (flagged.length > 0) {
        await NotificationsService.notifyReviewerDeactivatedAlert({
          reviewerNameAr: user.fullNameAr,
          flaggedSubmissions: flagged,
        });
      }
    }

    const populated = await UserModel.findById(user._id)
      .populate('facultyId', 'nameAr code')
      .lean<UserMapperInput | null>();
    const afterDto = mapUserToDto(
      populated ?? (user as unknown as UserMapperInput),
    );

    const flaggedCount = flagged.length;

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'USER_STATUS_CHANGED',
      summaryAr: input.isActive
        ? `تم تفعيل حساب ${user.fullNameAr}.`
        : `تم تعطيل حساب ${user.fullNameAr} وإنهاء جلساته النشطة${flaggedCount > 0 ? ` مع تعليم ${flaggedCount} تسليمات لإعادة توجيه المراجع` : ''}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.USER,
      entityId: afterDto.id,
      facultyId: user.facultyId ?? null,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      afterState: afterDto as unknown as Record<string, unknown>,
      req,
    });

    return afterDto;
  }

  static async resetPassword(
    actor: AuthenticatedActor,
    userId: string,
    input: ResetUserPasswordInput,
    req: Request,
  ): Promise<void> {
    const user = await UserModel.findById(userId);
    if (!user) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'المستخدم المطلوب غير موجود.',
      });
    }

    user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
    user.tokenVersion += 1;
    user.refreshTokenHash = null;
    user.set('refreshSessions', []);
    await user.save();
    invalidateActorCache(user._id.toHexString());

    SocketProvider.emitAuthSessionRevoked(
      user._id.toHexString(),
      'تم إنهاء الجلسة لإعادة تعيين كلمة المرور من قبل مسؤول النظام.',
    );

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'USER_PASSWORD_RESET',
      summaryAr: `تمت إعادة تعيين كلمة مرور حساب ${user.fullNameAr} وإبطال الجلسات السابقة.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.USER,
      entityId: user._id.toHexString(),
      facultyId: user.facultyId ?? null,
      req,
    });
  }
}
