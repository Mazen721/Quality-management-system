import type { Types } from 'mongoose';
import type {
  AuthFacultySummaryDto,
  UserDto,
  UserJobTitleAr,
  UserRole,
} from '@qms/shared';

export interface PopulatedFacultySummary {
  _id: Types.ObjectId;
  nameAr: string;
  code: string;
}

export interface UserMapperInput {
  _id: Types.ObjectId;
  fullNameAr: string;
  email: string;
  role: string;
  jobTitleAr: string;
  facultyId?: Types.ObjectId | PopulatedFacultySummary | null;
  isActive: boolean;
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function isPopulatedFaculty(
  value: Types.ObjectId | PopulatedFacultySummary | null | undefined,
): value is PopulatedFacultySummary {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    'nameAr' in value &&
    'code' in value
  );
}

export function mapUserToDto(user: UserMapperInput): UserDto {
  let facultyId: string | null = null;
  let faculty: AuthFacultySummaryDto | null = null;

  if (isPopulatedFaculty(user.facultyId)) {
    facultyId = user.facultyId._id.toHexString();
    faculty = {
      id: facultyId,
      nameAr: user.facultyId.nameAr,
      code: user.facultyId.code,
    };
  } else if (user.facultyId) {
    facultyId = user.facultyId.toHexString();
  }

  return {
    id: user._id.toHexString(),
    fullNameAr: user.fullNameAr,
    email: user.email,
    role: user.role as UserRole,
    jobTitleAr: user.jobTitleAr as UserJobTitleAr,
    facultyId,
    faculty,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
