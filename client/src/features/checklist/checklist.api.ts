import type {
  ChecklistFacultyPageDto,
  ChecklistHomeDto,
  ChecklistSlotDto,
  ChecklistVersionDto,
} from '@qms/shared';
import { apiFetchBlob, apiRequest } from '@/lib/api-client';

export async function fetchChecklistHome(): Promise<ChecklistHomeDto> {
  const res = await apiRequest<ChecklistHomeDto>('/checklist/faculties');
  return res.data;
}

export async function fetchChecklistFacultyPage(
  facultyId: string,
): Promise<ChecklistFacultyPageDto> {
  const res = await apiRequest<ChecklistFacultyPageDto>(
    `/checklist/faculties/${facultyId}`,
  );
  return res.data;
}

export async function uploadChecklistFile(
  slotId: string,
  file: File,
): Promise<ChecklistSlotDto> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/upload`,
    { method: 'POST', body: form },
  );
  return res.data;
}

export async function approveChecklistSlot(
  slotId: string,
): Promise<ChecklistSlotDto> {
  const res = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/approve`,
    { method: 'POST', body: {} },
  );
  return res.data;
}

export async function requestChecklistModification(
  slotId: string,
  noteAr: string,
): Promise<ChecklistSlotDto> {
  const res = await apiRequest<ChecklistSlotDto>(
    `/checklist/slots/${slotId}/request-modification`,
    { method: 'POST', body: { noteAr } },
  );
  return res.data;
}

export async function fetchChecklistVersions(
  slotId: string,
): Promise<ChecklistVersionDto[]> {
  const res = await apiRequest<ChecklistVersionDto[]>(
    `/checklist/slots/${slotId}/versions`,
  );
  return res.data;
}

export async function openChecklistFile(slotId: string): Promise<void> {
  const blob = await apiFetchBlob(`/checklist/slots/${slotId}/file`);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
