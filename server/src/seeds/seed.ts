import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import {
  CHECKLIST_ITEM_KEYS,
  CHECKLIST_STATUSES,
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
import { getStorageProvider } from '../providers/storage/storage.provider.js';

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

/** Arts faculty: light demo mix (8/18 approved, 11/18 filled). */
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
  password = DEFAULT_SEED_PASSWORD,
): Promise<{ filledSlots: number }> {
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
    uploadedAt: new Date('2026-11-02T09:00:00Z'),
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
      const day = 3 + ((hashCode(`${code}|${slot.itemKey}|${slot.subKey}`) + index) % 25);
      await fillSlot({
        slot,
        status,
        uploadedById: manager._id,
        uploadedAt: new Date(
          `2026-${index % 2 === 0 ? '11' : '12'}-${String(day).padStart(2, '0')}T09:00:00Z`,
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

async function runCliSeed(): Promise<void> {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  try {
    await seedInstitutionalData();
    const checklist = await seedChecklistDemoData();
    const [facultiesCount, programsCount, usersCount] = await Promise.all([
      FacultyModel.countDocuments(),
      ProgramModel.countDocuments(),
      UserModel.countDocuments(),
    ]);
    console.info(
      `[seed] Institutional data ready: ${facultiesCount} faculties, ${programsCount} programs, ${usersCount} users. Checklist demo slots filled: ${checklist.filledSlots}.`,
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
