import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import {
  CHECKLIST_ITEM_KEYS,
  CHECKLIST_STATUSES,
  TRAINING_AUDIENCES,
  TRAINING_COURSE_STATUSES,
  TRAINING_SCOPES,
  USER_JOB_TITLES_AR,
  USER_ROLES,
  type ChecklistStatus,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import { ChecklistFileVersionModel } from '../modules/checklist/checklist-file-version.model.js';
import { ChecklistSlotModel } from '../modules/checklist/checklist-slot.model.js';
import {
  ensureAllChecklistSlots,
  ensureUniversityPlanSlot,
} from '../modules/checklist/checklist.service.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { TrainingAttachmentModel } from '../modules/training/training-attachment.model.js';
import { TrainingCourseModel } from '../modules/training/training-course.model.js';
import { TrainingEvaluationModel } from '../modules/training/training-evaluation.model.js';
import { getStorageProvider } from '../providers/storage/storage.provider.js';

// Dev/test-only fallback. Production seeding requires SEED_DEFAULT_PASSWORD
// to be supplied explicitly via the environment.
const DEV_FALLBACK_SEED_PASSWORD = 'QmsPass123!';
const BCRYPT_ROUNDS = 10;

export function resolveSeedPassword(override?: string): string {
  const configured = (
    override ??
    process.env.SEED_DEFAULT_PASSWORD ??
    ''
  ).trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SEED_DEFAULT_PASSWORD must be set explicitly when seeding in production.',
    );
  }
  return DEV_FALLBACK_SEED_PASSWORD;
}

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
  passwordInput?: string,
): Promise<{
  facultiesCount: number;
  programsCount: number;
  usersCount: number;
}> {
  const password = resolveSeedPassword(passwordInput);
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

/**
 * 002-simplify-checklist demo data (CLI seed only — seedInstitutionalData
 * above stays untouched so existing integration tests keep their fixtures).
 * Adds the remaining faculties/programs/managers from the approved concept
 * and fills checklist slots with varied statuses + real sample files.
 * Idempotent: only empty MISSING slots are filled; re-running never
 * overwrites an uploaded file or a reviewed status.
 */
const EXTRA_FACULTIES: readonly SeedFacultyDef[] = [
  { code: 'DENT', nameAr: 'كلية طب وجراحة الفم والأسنان', descriptionAr: 'تضم برنامج طب وجراحة الفم والأسنان ووحدة ضمان الجودة بالكلية.' },
  { code: 'PHARM', nameAr: 'كلية الصيدلة', descriptionAr: 'تضم برامج الصيدلة والصيدلة الإكلينيكية ووحدة ضمان الجودة بالكلية.' },
  { code: 'NURS', nameAr: 'كلية التمريض', descriptionAr: 'تضم برنامج علوم التمريض ووحدة ضمان الجودة بالكلية.' },
  { code: 'AHST', nameAr: 'كلية تكنولوجيا العلوم الصحية التطبيقية', descriptionAr: 'تضم برامج المختبرات الطبية وتكنولوجيا الأشعة ووحدة ضمان الجودة بالكلية.' },
  { code: 'ECON', nameAr: 'كلية الاقتصاد والعلوم الإدارية', descriptionAr: 'تضم برامج التسويق الرقمي وريادة الأعمال والمحاسبة القانونية وإدارة الأعمال الهندسية ووحدة ضمان الجودة بالكلية.' },
];

const EXTRA_PROGRAMS: readonly SeedProgramDef[] = [
  { facultyCode: 'ENG', code: 'ENG-CIVIL', nameAr: 'برنامج الهندسة المدنية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ENG', code: 'ENG-ELEC', nameAr: 'برنامج الهندسة الكهربائية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ENG', code: 'ENG-MECH', nameAr: 'برنامج الهندسة الميكانيكية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ARTS', code: 'ARTS-HIST', nameAr: 'برنامج التاريخ والحضارة', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'DENT', code: 'DENT-BDS', nameAr: 'برنامج طب وجراحة الفم والأسنان', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'PHARM', code: 'PHARM-PHARMD', nameAr: 'برنامج الصيدلة الإكلينيكية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'PHARM', code: 'PHARM-BPHARM', nameAr: 'برنامج الصيدلة', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'NURS', code: 'NURS-BSN', nameAr: 'برنامج علوم التمريض', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'AHST', code: 'AHST-MLT', nameAr: 'برنامج تكنولوجيا المختبرات الطبية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'AHST', code: 'AHST-RAD', nameAr: 'برنامج تكنولوجيا الأشعة والتصوير الطبي', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ECON', code: 'ECON-DM', nameAr: 'برنامج التسويق الرقمي والعمليات الإلكترونية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ECON', code: 'ECON-ENT', nameAr: 'برنامج ريادة الأعمال الإلكترونية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ECON', code: 'ECON-LACC', nameAr: 'برنامج المحاسبة القانونية', degreeTypeAr: 'بكالوريوس' },
  { facultyCode: 'ECON', code: 'ECON-EBA', nameAr: 'برنامج إدارة الأعمال الهندسية', degreeTypeAr: 'بكالوريوس' },
];

const EXTRA_MANAGERS: readonly SeedUserDef[] = [
  { email: 'arts.quality@mnu.edu.eg', fullNameAr: 'د. سامح عبد العزيز النجار', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'ARTS' },
  { email: 'dent.quality@mnu.edu.eg', fullNameAr: 'د. منى حسان الشريف', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'DENT' },
  { email: 'pharm.quality@mnu.edu.eg', fullNameAr: 'د. عمر فاروق الزيات', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'PHARM' },
  { email: 'nurs.quality@mnu.edu.eg', fullNameAr: 'د. هالة إبراهيم منصور', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'NURS' },
  { email: 'ahst.quality@mnu.edu.eg', fullNameAr: 'د. ياسر محمود القاضي', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'AHST' },
  { email: 'econ.quality@mnu.edu.eg', fullNameAr: 'د. رنا وليد الحسيني', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'ECON' },
];

function samplePdfBuffer(titleAr: string): Buffer {
  return Buffer.from(
    `%PDF-1.4\n% ${titleAr}\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n` +
      `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n` +
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n` +
      `trailer\n<< /Root 1 0 R >>\n%%EOF\n`,
    'utf8',
  );
}

function sampleMp4Buffer(): Buffer {
  const buf = Buffer.alloc(64);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  buf.writeUInt32BE(512, 12);
  buf.write('isomiso2', 16, 'ascii');
  return buf;
}

function hashCode(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** Arts faculty: light demo mix (8/18 approved, 12/18 filled). */
const ARTS_PATTERN: Record<string, ChecklistStatus> = {
  'faculty-strategic-plan|': CHECKLIST_STATUSES.APPROVED,
  'undergrad-bylaw|': CHECKLIST_STATUSES.APPROVED,
  'postgrad-bylaw|': CHECKLIST_STATUSES.WAITING_REVIEW,
  'self-study|': CHECKLIST_STATUSES.NEEDS_MODIFICATION,
  'annual-report|2024': CHECKLIST_STATUSES.APPROVED,
  'annual-report|2025': CHECKLIST_STATUSES.MISSING,
  'annual-report|2026': CHECKLIST_STATUSES.WAITING_REVIEW,
  'supporting-docs-index|': CHECKLIST_STATUSES.APPROVED,
  'unit-manager-selection|': CHECKLIST_STATUSES.MISSING,
  'evacuation-video|2023 / 2024': CHECKLIST_STATUSES.APPROVED,
  'evacuation-video|2024 / 2025': CHECKLIST_STATUSES.APPROVED,
  'evacuation-video|2025 / 2026': CHECKLIST_STATUSES.MISSING,
  'training-plan|': CHECKLIST_STATUSES.APPROVED,
  'teaching-strategies|': CHECKLIST_STATUSES.MISSING,
  'student-guide|': CHECKLIST_STATUSES.MISSING,
};

// Light demo data (Mazen, 2026-12-16): roughly half to two-thirds of
// slots filled per faculty, not a fully-loaded history.
const TARGET_APPROVED_FRACTION: Record<string, number> = {
  MED: 0.56, DENT: 0.53, ENG: 0.5, PHARM: 0.5,
  ECON: 0.47, NURS: 0.44, AHST: 0.41,
};

export async function seedChecklistDemoData(
  passwordInput?: string,
): Promise<{ filledSlots: number }> {
  const seedNowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const password = resolveSeedPassword(passwordInput);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const sysAdmin = await UserModel.findOne({ email: 'admin@mnu.edu.eg' }).orFail();
  const centre = await UserModel.findOne({
    email: 'center.director@mnu.edu.eg',
  }).orFail();

  const facultyByCode = new Map<string, InstanceType<typeof FacultyModel>>();
  for (const fac of [...SEED_FACULTIES, ...EXTRA_FACULTIES]) {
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
    facultyByCode.set(fac.code, doc);
  }

  for (const prog of [...SEED_PROGRAMS, ...EXTRA_PROGRAMS]) {
    const faculty = facultyByCode.get(prog.facultyCode);
    if (!faculty) continue;
    await ProgramModel.findOneAndUpdate(
      { code: prog.code },
      {
        $setOnInsert: {
          facultyId: faculty._id,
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

  for (const userDef of EXTRA_MANAGERS) {
    const faculty = userDef.facultyCode
      ? facultyByCode.get(userDef.facultyCode)
      : undefined;
    await UserModel.findOneAndUpdate(
      { email: userDef.email },
      {
        $setOnInsert: {
          fullNameAr: userDef.fullNameAr,
          email: userDef.email,
          passwordHash,
          role: userDef.role,
          jobTitleAr: userDef.jobTitleAr,
          facultyId: faculty?._id ?? null,
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  }

  await ensureAllChecklistSlots();
  const storage = getStorageProvider();
  let filledSlots = 0;

  const fillSlot = async (params: {
    slot: InstanceType<typeof ChecklistSlotModel>;
    status: ChecklistStatus;
    uploadedById: typeof centre._id;
    uploadedAt: Date;
    filename: string;
    reviewNoteAr?: string;
  }): Promise<void> => {
    const { slot } = params;
    if (slot.currentVersionId || params.status === CHECKLIST_STATUSES.MISSING) {
      return;
    }
    const isVideo = slot.fileKind === 'video';
    const buffer = isVideo
      ? sampleMp4Buffer()
      : samplePdfBuffer(params.filename);
    const storageKey = `checklist/${slot._id.toHexString()}/v1-seed.${isVideo ? 'mp4' : 'pdf'}`;
    let put;
    try {
      put = await storage.putBuffer(storageKey, buffer);
    } catch (error) {
      // One rejected sample file must not abort the whole demo seed.
      console.error(`[seed] Skipping ${params.filename}:`, error);
      return;
    }
    const version = await ChecklistFileVersionModel.create({
      slotId: slot._id,
      facultyId: slot.facultyId,
      versionNumber: 1,
      originalFilename: params.filename,
      fileFormat: isVideo ? 'MP4' : 'PDF',
      mimeType: isVideo ? 'video/mp4' : 'application/pdf',
      byteSize: put.byteSize,
      sha256Checksum: put.sha256Checksum,
      storageProvider: storage.providerName,
      storageKey: put.storageKey ?? storageKey,
      uploadNoteAr: null,
      uploadedById: params.uploadedById,
      createdAt: params.uploadedAt,
    });
    slot.currentVersionId = version._id;
    slot.status = params.status;
    slot.lastUploadedAt = params.uploadedAt;
    if (params.reviewNoteAr) {
      slot.reviewNoteAr = params.reviewNoteAr;
      slot.reviewNoteAt = params.uploadedAt;
      slot.reviewNoteById = centre._id;
    }
    await slot.save();
    filledSlots += 1;
  };

  // University strategic plan: centre uploads once.
  await ensureUniversityPlanSlot();
  const planSlot = await ChecklistSlotModel.findOne({
    facultyId: null,
    itemKey: CHECKLIST_ITEM_KEYS.UNIVERSITY_STRATEGIC_PLAN,
  }).orFail();
  await fillSlot({
    slot: planSlot,
    status: CHECKLIST_STATUSES.APPROVED,
    uploadedById: centre._id,
    uploadedAt: new Date(seedNowMs - 46 * dayMs),
    filename: 'الخطة-الاستراتيجية-للجامعة.pdf',
  });

  const programs = await ProgramModel.find({}).lean();
  const programCodeById = new Map(
    programs.map((p) => [p._id.toHexString(), p.code]),
  );

  for (const [code, faculty] of facultyByCode) {
    const manager = await UserModel.findOne({
      role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
      facultyId: faculty._id,
      isActive: true,
    });
    if (!manager) continue;

    const slots = await ChecklistSlotModel.find({
      facultyId: faculty._id,
      isActive: true,
      countedInPercentage: true,
    }).sort({ sortOrder: 1 });

    const statusBySlotId = new Map<string, ChecklistStatus>();
    if (code === 'ARTS') {
      for (const slot of slots) {
        if (slot.itemKey === CHECKLIST_ITEM_KEYS.PROGRAM) {
          const progCode = slot.programId
            ? programCodeById.get(slot.programId.toHexString())
            : '';
          statusBySlotId.set(
            slot._id.toHexString(),
            progCode === 'ARTS-AR'
              ? CHECKLIST_STATUSES.APPROVED
              : progCode === 'ARTS-EN'
                ? CHECKLIST_STATUSES.WAITING_REVIEW
                : CHECKLIST_STATUSES.MISSING,
          );
        } else {
          statusBySlotId.set(
            slot._id.toHexString(),
            ARTS_PATTERN[`${slot.itemKey}|${slot.subKey}`] ??
              CHECKLIST_STATUSES.MISSING,
          );
        }
      }
    } else {
      const shuffled = [...slots].sort(
        (a, b) =>
          hashCode(`${code}|${a.itemKey}|${a.subKey}`) -
          hashCode(`${code}|${b.itemKey}|${b.subKey}`),
      );
      const approvedCount = Math.round(
        slots.length * (TARGET_APPROVED_FRACTION[code] ?? 0.6),
      );
      shuffled.forEach((slot, index) => {
        statusBySlotId.set(
          slot._id.toHexString(),
          index < approvedCount
            ? CHECKLIST_STATUSES.APPROVED
            : index < approvedCount + 2
              ? CHECKLIST_STATUSES.WAITING_REVIEW
              : index === approvedCount + 2
                ? CHECKLIST_STATUSES.NEEDS_MODIFICATION
                : CHECKLIST_STATUSES.MISSING,
        );
      });
    }

    for (const [index, slot] of slots.entries()) {
      const status =
        statusBySlotId.get(slot._id.toHexString()) ??
        CHECKLIST_STATUSES.MISSING;
      const slotHash = hashCode(`${code}|${slot.itemKey}|${slot.subKey}`);
      const daysAgo = 1 + ((slotHash + index) % 40);
      const hoursAgo = 1 + (slotHash % 11);
      await fillSlot({
        slot,
        status,
        uploadedById: manager._id,
        uploadedAt: new Date(
          seedNowMs -
            daysAgo * dayMs -
            hoursAgo * 60 * 60 * 1000,
        ),
        filename:
          slot.fileKind === 'video'
            ? `فيديو-الإخلاء-${slot.subKey.replaceAll(' ', '')}.mp4`
            : `${slot.titleAr.replaceAll(' ', '-')}.pdf`,
        reviewNoteAr:
          status === CHECKLIST_STATUSES.NEEDS_MODIFICATION
            ? code === 'ARTS' && slot.itemKey === CHECKLIST_ITEM_KEYS.SELF_STUDY
              ? 'حدّثوا أعداد الطلاب لآخر عام جامعي قبل الاعتماد'
              : 'يرجى مراجعة البيانات وتحديثها لآخر عام جامعي ثم إعادة الرفع'
            : undefined,
      });
    }
  }

  return { filledSlots };
}

/**
 * 003-training light demo data: 4 courses only (university upcoming, one
 * faculty past with photos/report/evaluations, one multi-faculty, one
 * draft). Idempotent by title; re-running never duplicates or overwrites.
 */
function samplePngBuffer(): Buffer {
  // 1x1 transparent PNG.
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  );
}

export async function seedTrainingDemoData(): Promise<{
  createdCourses: number;
}> {
  const centre = await UserModel.findOne({
    email: 'center.director@mnu.edu.eg',
  }).orFail();
  const deputy = await UserModel.findOne({
    email: 'center.deputy@mnu.edu.eg',
  }).orFail();
  const artsManager = await UserModel.findOne({
    email: 'arts.quality@mnu.edu.eg',
  });
  const engManager = await UserModel.findOne({
    email: 'eng.quality@mnu.edu.eg',
  }).orFail();
  const medManager = await UserModel.findOne({
    email: 'med.quality@mnu.edu.eg',
  }).orFail();
  const facultyByCode = new Map<string, InstanceType<typeof FacultyModel>>();
  for (const code of ['ARTS', 'ENG', 'MED', 'DENT', 'PHARM']) {
    const faculty = await FacultyModel.findOne({ code });
    if (faculty) facultyByCode.set(code, faculty);
  }
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  let createdCourses = 0;

  const upsertCourse = async (def: {
    titleAr: string;
    descriptionAr: string;
    lecturerNameAr: string;
    placeAr: string;
    startsAt: Date;
    audience: (typeof TRAINING_AUDIENCES)[keyof typeof TRAINING_AUDIENCES];
    scope: (typeof TRAINING_SCOPES)[keyof typeof TRAINING_SCOPES];
    targetCodes: string[];
    status: (typeof TRAINING_COURSE_STATUSES)[keyof typeof TRAINING_COURSE_STATUSES];
    createdById: typeof centre._id;
    externalFormUrl?: string | null;
  }) => {
    const existing = await TrainingCourseModel.findOne({
      titleAr: def.titleAr,
    });
    if (existing) return existing;
    createdCourses += 1;
    return TrainingCourseModel.create({
      titleAr: def.titleAr,
      descriptionAr: def.descriptionAr,
      lecturerNameAr: def.lecturerNameAr,
      placeAr: def.placeAr,
      startsAt: def.startsAt,
      audience: def.audience,
      scope: def.scope,
      targetFacultyIds: def.targetCodes.flatMap((code) => {
        const faculty = facultyByCode.get(code);
        return faculty ? [faculty._id] : [];
      }),
      status: def.status,
      externalFormUrl: def.externalFormUrl ?? null,
      extraLinkUrl: null,
      createdById: def.createdById,
      publishedAt:
        def.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? new Date(def.startsAt.getTime() - 7 * day)
          : null,
    });
  };

  await upsertCourse({
    titleAr: 'دورة معايير الاعتماد الأكاديمي وضمان الجودة',
    descriptionAr:
      'دورة على مستوى الجامعة لشرح معايير الاعتماد ومتطلبات ملف كل كلية، موجهة لوحدات الجودة بالكليات.',
    lecturerNameAr: 'أ.د. سلوى عبد الرحمن حسن',
    placeAr: 'قاعة المؤتمرات الرئيسية',
    startsAt: new Date(now + 10 * day),
    audience: TRAINING_AUDIENCES.FACULTY_MEMBERS,
    scope: TRAINING_SCOPES.UNIVERSITY,
    targetCodes: [],
    status: TRAINING_COURSE_STATUSES.PUBLISHED,
    createdById: centre._id,
  });

  const pastCourse = artsManager
    ? await upsertCourse({
        titleAr: 'ورشة إعداد الدراسة الذاتية للكلية',
        descriptionAr:
          'ورشة عملية لمديري وحدات الجودة عن خطوات إعداد الدراسة الذاتية وفهرس الوثائق الداعمة.',
        lecturerNameAr: 'د. سامح عبد العزيز النجار',
        placeAr: 'قاعة التدريب بكلية الآداب',
        startsAt: new Date(now - 14 * day),
        audience: TRAINING_AUDIENCES.ADMINISTRATIVE_STAFF,
        scope: TRAINING_SCOPES.FACULTIES,
        targetCodes: ['ARTS'],
        status: TRAINING_COURSE_STATUSES.PUBLISHED,
        createdById: artsManager._id,
        externalFormUrl:
          process.env.SEED_TRAINING_EVAL_FORM_URL?.trim() || null,
      })
    : null;

  await upsertCourse({
    titleAr: 'دورة السلامة والإخلاء في الكليات الطبية',
    descriptionAr:
      'دورة مشتركة لكليات الطب وطب الأسنان والصيدلة عن خطط الإخلاء وتجربة الإخلاء السنوية.',
    lecturerNameAr: 'د. أحمد فؤاد الشناوي',
    placeAr: 'المدرج الرئيسي بكلية الطب',
    startsAt: new Date(now + 21 * day),
    audience: TRAINING_AUDIENCES.ALL,
    scope: TRAINING_SCOPES.FACULTIES,
    targetCodes: ['MED', 'DENT', 'PHARM'],
    status: TRAINING_COURSE_STATUSES.PUBLISHED,
    createdById: centre._id,
  });

  await upsertCourse({
    titleAr: 'مسودة: دورة مهارات التدريس الجامعي',
    descriptionAr: 'مسودة قيد الإعداد من كلية الهندسة، لسه ما اتنشرتش.',
    lecturerNameAr: 'د. مروة سامي الدسوقي',
    placeAr: 'قاعة التدريب بكلية الهندسة',
    startsAt: new Date(now + 30 * day),
    audience: TRAINING_AUDIENCES.FACULTY_MEMBERS,
    scope: TRAINING_SCOPES.FACULTIES,
    targetCodes: ['ENG'],
    status: TRAINING_COURSE_STATUSES.DRAFT,
    createdById: engManager._id,
  });

  if (pastCourse && artsManager) {
    const storage = getStorageProvider();
    const seedAttachment = async (params: {
      kind: 'PHOTO' | 'REPORT' | 'ANALYSIS_REPORT';
      filename: string;
      buffer: Buffer;
      fileFormat: 'PNG' | 'PDF';
      mimeType: string;
    }) => {
      const exists = await TrainingAttachmentModel.exists({
        courseId: pastCourse._id,
        originalFilename: params.filename,
      });
      if (exists) return;
      const ext = params.fileFormat.toLowerCase();
      const logicalKey = `training/${pastCourse._id.toHexString()}/seed-${params.kind.toLowerCase()}.${ext}`;
      let put;
      try {
        put = await storage.putBuffer(logicalKey, params.buffer);
      } catch (error) {
        console.error(`[seed] Skipping ${params.filename}:`, error);
        return;
      }
      await TrainingAttachmentModel.create({
        courseId: pastCourse._id,
        kind: params.kind,
        originalFilename: params.filename,
        fileFormat: params.fileFormat,
        mimeType: params.mimeType,
        byteSize: put.byteSize,
        sha256Checksum: put.sha256Checksum,
        storageProvider: storage.providerName,
        storageKey: put.storageKey ?? logicalKey,
        uploadedById: artsManager._id,
      });
    };
    await seedAttachment({
      kind: 'PHOTO',
      filename: 'صورة-من-ورشة-الدراسة-الذاتية.png',
      buffer: samplePngBuffer(),
      fileFormat: 'PNG',
      mimeType: 'image/png',
    });
    await seedAttachment({
      kind: 'REPORT',
      filename: 'تقرير-ورشة-الدراسة-الذاتية.pdf',
      buffer: samplePdfBuffer('تقرير ورشة الدراسة الذاتية'),
      fileFormat: 'PDF',
      mimeType: 'application/pdf',
    });
    await seedAttachment({
      kind: 'ANALYSIS_REPORT',
      filename: 'تحليل-نتائج-تقييم-الورشة.pdf',
      buffer: samplePdfBuffer('تحليل نتائج تقييم الورشة'),
      fileFormat: 'PDF',
      mimeType: 'application/pdf',
    });

    const seedEvaluations = [
      { evaluatorId: centre._id, overallRating: 5, lecturerRating: 5, contentRating: 4, organizationRating: 5, benefitRating: 5, notesAr: 'ورشة منظمة ومفيدة لوحدات الجودة.' },
      { evaluatorId: deputy._id, overallRating: 4, lecturerRating: 4, contentRating: 4, organizationRating: 4, benefitRating: 4, notesAr: null },
      { evaluatorId: medManager._id, overallRating: 5, lecturerRating: 4, contentRating: 5, organizationRating: 4, benefitRating: 5, notesAr: null },
    ];
    for (const evaluation of seedEvaluations) {
      await TrainingEvaluationModel.updateOne(
        { courseId: pastCourse._id, evaluatorId: evaluation.evaluatorId },
        { $setOnInsert: { courseId: pastCourse._id, ...evaluation } },
        { upsert: true },
      );
    }
  }

  return { createdCourses };
}

async function runCliSeed(): Promise<void> {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  try {
    await seedInstitutionalData();
    const checklist = await seedChecklistDemoData();
    const training = await seedTrainingDemoData();
    const [facultiesCount, programsCount, usersCount] = await Promise.all([
      FacultyModel.countDocuments(),
      ProgramModel.countDocuments(),
      UserModel.countDocuments(),
    ]);
    console.info(
      `[seed] Institutional data ready: ${facultiesCount} faculties, ${programsCount} programs, ${usersCount} users. Checklist demo slots filled: ${checklist.filledSlots}. Training demo courses created: ${training.createdCourses}.`,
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
