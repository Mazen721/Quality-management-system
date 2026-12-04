import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import {
  USER_JOB_TITLES_AR,
  USER_ROLES,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { UserModel } from '../modules/users/user.model.js';

const DEFAULT_SEED_PASSWORD = 'QmsPass123!';
const BCRYPT_ROUNDS = 12;

interface SeedFacultyDef {
  code: string;
  nameAr: string;
  descriptionAr: string;
}

interface SeedProgramDef {
  facultyCode: string;
  code: string;
  nameAr: string;
  degreeTypeAr: string;
}

interface SeedUserDef {
  email: string;
  fullNameAr: string;
  role: UserRole;
  jobTitleAr: UserJobTitleAr;
  facultyCode?: string;
}

const SEED_FACULTIES: readonly SeedFacultyDef[] = [
  {
    code: 'ENG',
    nameAr: 'كلية الهندسة',
    descriptionAr: 'تضم البرامج الهندسية المعتمدة ووحدة ضمان الجودة بالكلية.',
  },
  {
    code: 'MED',
    nameAr: 'كلية الطب',
    descriptionAr: 'تضم برنامج الطب والجراحة ووحدة التعليم الطبي والجودة.',
  },
  {
    code: 'ARTS',
    nameAr: 'كلية الآداب والعلوم الإنسانية',
    descriptionAr: 'تضم برامج اللغة العربية واللغة الإنجليزية والتاريخ ووحدة ضمان الجودة بالكلية.',
  },
];

const SEED_PROGRAMS: readonly SeedProgramDef[] = [
  {
    facultyCode: 'ENG',
    code: 'ENG-SE',
    nameAr: 'برنامج هندسة البرمجيات',
    degreeTypeAr: 'بكالوريوس',
  },
  {
    facultyCode: 'ENG',
    code: 'ENG-ARCH',
    nameAr: 'برنامج الهندسة المعمارية',
    degreeTypeAr: 'بكالوريوس',
  },
  {
    facultyCode: 'MED',
    code: 'MED-MBBS',
    nameAr: 'برنامج الطب والجراحة',
    degreeTypeAr: 'بكالوريوس',
  },
  {
    facultyCode: 'ARTS',
    code: 'ARTS-AR',
    nameAr: 'برنامج اللغة العربية وآدابها',
    degreeTypeAr: 'بكالوريوس',
  },
  {
    facultyCode: 'ARTS',
    code: 'ARTS-EN',
    nameAr: 'برنامج اللغة الإنجليزية وآدابها',
    degreeTypeAr: 'بكالوريوس',
  },
];

const SEED_USERS: readonly SeedUserDef[] = [
  {
    email: 'admin@mnu.edu.eg',
    fullNameAr: 'أ.د. طارق محمود العزب',
    role: USER_ROLES.SYSTEM_ADMIN,
    jobTitleAr: USER_JOB_TITLES_AR.SYSTEM_ADMIN,
  },
  {
    email: 'center.director@mnu.edu.eg',
    fullNameAr: 'أ.د. سلوى عبد الرحمن حسن',
    role: USER_ROLES.CENTER_ADMIN,
    jobTitleAr: USER_JOB_TITLES_AR.CENTER_DIRECTOR,
  },
  {
    email: 'center.deputy@mnu.edu.eg',
    fullNameAr: 'د. أحمد فؤاد الشناوي',
    role: USER_ROLES.CENTER_ADMIN,
    jobTitleAr: USER_JOB_TITLES_AR.CENTER_DEPUTY_DIRECTOR,
  },
  {
    email: 'eng.quality@mnu.edu.eg',
    fullNameAr: 'د. مروة سامي الدسوقي',
    role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
    jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR,
    facultyCode: 'ENG',
  },
  {
    email: 'med.quality@mnu.edu.eg',
    fullNameAr: 'د. خالد نبيل السعيد',
    role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
    jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR,
    facultyCode: 'MED',
  },
  {
    email: 'reviewer1@mnu.edu.eg',
    fullNameAr: 'أ.د. هبة الله مصطفى كامل',
    role: USER_ROLES.REVIEWER,
    jobTitleAr: USER_JOB_TITLES_AR.REVIEWER,
  },
  {
    email: 'reviewer2@mnu.edu.eg',
    fullNameAr: 'د. كريم عادل المنسي',
    role: USER_ROLES.REVIEWER,
    jobTitleAr: USER_JOB_TITLES_AR.REVIEWER,
  },
];

export async function seedInstitutionalData(
  password = DEFAULT_SEED_PASSWORD,
): Promise<{
  facultiesCount: number;
  programsCount: number;
  usersCount: number;
}> {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const sysAdminDef = SEED_USERS[0];
  const sysAdmin = await UserModel.findOneAndUpdate(
    { email: sysAdminDef.email },
    {
      $setOnInsert: {
        fullNameAr: sysAdminDef.fullNameAr,
        email: sysAdminDef.email,
        passwordHash,
        role: sysAdminDef.role,
        jobTitleAr: sysAdminDef.jobTitleAr,
        facultyId: null,
        isActive: true,
      },
    },
    { upsert: true, returnDocument: 'after' },
  );

  const facultyByCode = new Map<string, typeof FacultyModel.prototype._id>();

  for (const fac of SEED_FACULTIES) {
    const doc = await FacultyModel.findOneAndUpdate(
      { code: fac.code },
      {
        $setOnInsert: {
          nameAr: fac.nameAr,
          code: fac.code,
          descriptionAr: fac.descriptionAr,
          isActive: true,
          createdById: sysAdmin._id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    facultyByCode.set(fac.code, doc._id);
  }

  for (const prog of SEED_PROGRAMS) {
    const facultyId = facultyByCode.get(prog.facultyCode);
    if (!facultyId) continue;

    await ProgramModel.findOneAndUpdate(
      { code: prog.code },
      {
        $setOnInsert: {
          facultyId,
          nameAr: prog.nameAr,
          code: prog.code,
          degreeTypeAr: prog.degreeTypeAr,
          isActive: true,
          createdById: sysAdmin._id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  for (const userDef of SEED_USERS.slice(1)) {
    const facultyId = userDef.facultyCode
      ? (facultyByCode.get(userDef.facultyCode) ?? null)
      : null;

    await UserModel.findOneAndUpdate(
      { email: userDef.email },
      {
        $setOnInsert: {
          fullNameAr: userDef.fullNameAr,
          email: userDef.email,
          passwordHash,
          role: userDef.role,
          jobTitleAr: userDef.jobTitleAr,
          facultyId,
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  const [facultiesCount, programsCount, usersCount] = await Promise.all([
    FacultyModel.countDocuments(),
    ProgramModel.countDocuments(),
    UserModel.countDocuments(),
  ]);

  return { facultiesCount, programsCount, usersCount };
}

async function runCliSeed(): Promise<void> {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  try {
    const summary = await seedInstitutionalData();
    console.info(
      `[seed] Institutional data ready: ${summary.facultiesCount} faculties, ${summary.programsCount} programs, ${summary.usersCount} users.`,
    );
  } finally {
    await disconnectDatabase();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  void runCliSeed().catch((err: unknown) => {
    console.error('[seed] Failed to seed institutional data:', err);
    process.exit(1);
  });
}
