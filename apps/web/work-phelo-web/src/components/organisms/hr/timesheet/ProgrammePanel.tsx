'use client';

import { useState } from 'react';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import { Button } from '@/components/atoms/Button';
import { DatePicker } from '@/components/atoms/DatePicker';
import { Input } from '@/components/atoms/Input';
import { MultiSelect } from '@/components/atoms/MultiSelect';
import { NumberField } from '@/components/atoms/NumberField';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import {
  clientValue,
  PickedProjectClient,
  ProjectClientSelect,
} from '@/components/molecules/hr/projects/ProjectClientSelect';
import { useEmployeeOptions } from '@/hooks/hr/useEmployees';
import { useProjectMembers, useProjects } from '@/hooks/hr/useProjects';
import { useTimeSheetRecords } from '@/hooks/hr/useTimeSheetRecords';
import { usePermission } from '@/hooks/hr/usePermission';
import { useSaveAction } from '@/hooks/hr/useSaveAction';
import { Permission } from '@/lib/permissionMap';
import { programmeActivities } from '@/lib/programmeActivities';
import { toDateOnly } from '@/lib/utils';
import { Project } from '@/types/hr';
import type { Programme } from '@/types/timesheet';

interface ProgrammeForm {
  name: string;
  donor?: PickedProjectClient;
  managerId: string;
  startDate: string;
  endDate: string;
  budget: number;
  estimatedHours: number;
}

const EMPTY_FORM: ProgrammeForm = {
  name: '',
  donor: undefined,
  managerId: '',
  startDate: '',
  endDate: '',
  budget: 0,
  estimatedHours: 0,
};

/** The form's details as the project in project management has them. */
function formFromProject(project: Project): ProgrammeForm {
  return {
    name: project.name,
    // A client with no source recorded is a marketing one.
    donor: project.clientId
      ? {
          id: project.clientId,
          name: project.clientName ?? 'Unnamed client',
          source: project.clientSource ?? 'MARKETING',
        }
      : undefined,
    managerId: project.managerId ?? '',
    startDate: toDateOnly(project.startDate),
    endDate: toDateOnly(project.endDate),
    budget: project.budget ?? 0,
    estimatedHours: project.pricing?.estimatedHours ?? 0,
  };
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** A saved programme being changed, or copied into a new one. */
  source?: { mode: 'edit' | 'duplicate'; programme: Programme };
}

/** Adds a programme, either from scratch or filled in from a project in project management. */
export function ProgrammePanel({ isOpen, onClose, source }: Props) {
  const { data: projects = [] } = useProjects();
  const { data: employees = [] } = useEmployeeOptions();
  const { save, saving } = useSaveAction();
  const { addProgramme, updateProgramme, donorDetails } = useTimeSheetRecords();
  const seesAllFinances = usePermission(Permission.READ_TIME_FINANCES);
  const archivedClients = Object.keys(donorDetails).filter((id) => donorDetails[id].archived);
  const [projectId, setProjectId] = useState('');
  const [nameError, setNameError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  // Null until changed, so a picked project's members show once they have loaded.
  const [pickedMembers, setPickedMembers] = useState<string[] | null>(null);
  const { data: projectMembers = [] } = useProjectMembers(projectId);
  const [dateError, setDateError] = useState('');
  const editing = source?.mode === 'edit';
  // A new programme's money can be set by whoever may see money; a saved one says for itself.
  const showMoney = editing ? !!source.programme.access?.finances : seesAllFinances;

  // The form takes the programme's details each time the panel opens on one.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen && source) {
      const from = source.programme;
      const copying = source.mode === 'duplicate';
      setForm({
        name: copying ? `${from.name} (Copy)` : from.name,
        donor: from.donor,
        managerId: from.managerId,
        // A copy runs on its own dates.
        startDate: copying ? '' : from.startDate,
        endDate: copying ? '' : from.endDate,
        budget: from.budget,
        estimatedHours: from.estimatedHours,
      });
      setPickedMembers(from.memberIds);
    }
  }

  const memberIds = pickedMembers ?? projectMembers.map((m) => m.employeeId);
  const employeeOptions = employees.map((e) => ({
    value: e.id,
    label: `${e.firstName} ${e.lastName}`,
    sublabel: e.jobTitle,
  }));
  // A project's member who isn't in the employee list is still named.
  const memberOptions = [
    ...employeeOptions,
    ...projectMembers
      .filter((m) => !employees.some((e) => e.id === m.employeeId))
      .map((m) => ({ value: m.employeeId, label: m.name, sublabel: m.jobTitle })),
  ];
  const rate = form.estimatedHours > 0 ? form.budget / form.estimatedHours : 0;
  const endsBeforeStart = !!form.startDate && !!form.endDate && form.endDate < form.startDate;

  const set = <K extends keyof ProgrammeForm>(key: K, value: ProgrammeForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const handleProjectChange = (id: string) => {
    const project = projects.find((p) => p.id === id);
    setProjectId(id);
    setForm(project ? formFromProject(project) : EMPTY_FORM);
    setPickedMembers(null);
    setNameError('');
  };

  const handleClose = () => {
    handleProjectChange('');
    setDateError('');
    onClose();
  };

  const handleSave = async () => {
    if (!form.name.trim()) return setNameError('Enter the project name');
    if (endsBeforeStart) return;
    if (source?.mode === 'duplicate' && (!form.startDate || !form.endDate)) {
      return setDateError('Pick the new dates');
    }
    const { budget, ...rest } = form;
    const details = {
      ...rest,
      name: form.name.trim(),
      memberIds,
      budget: showMoney ? budget : 0,
    };

    const saved = await save(
      () => {
        if (source?.mode === 'edit') {
          // Money you can't see is left as it is.
          return updateProgramme(source.programme.id, {
            ...details,
            budget: showMoney ? budget : undefined,
          });
        }
        if (!source) return addProgramme({ ...details, sourceProjectId: projectId || undefined });
        const from = source.programme;
        const team = new Set([details.managerId, ...memberIds]);
        return addProgramme({
          ...details,
          sourceProjectId: from.sourceProjectId,
          // All open again.
          activities: programmeActivities(from),
          memberRates: showMoney
            ? Object.fromEntries(
                Object.entries(from.memberRates ?? {}).filter(([id]) => team.has(id)),
              )
            : undefined,
          billing: showMoney ? from.billing : undefined,
          tracking: showMoney ? from.tracking : undefined,
        });
      },
      'Failed to save the programme',
      editing ? 'Programme updated' : 'Programme saved',
    );
    if (saved) handleClose();
  };

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={handleClose}
      title={editing ? 'Edit Programme' : source ? 'Duplicate Programme' : 'Add Programme'}
      description={
        editing
          ? 'Change the project’s details.'
          : source
            ? 'Its activities, members, rates and set-up come with it. No logged time is copied.'
            : 'Fill in the details, or start from an existing project.'
      }
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} isLoading={saving} loadingText="Saving…">
            {editing ? 'Save Changes' : 'Save Programme'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {!source && (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <SearchSelect
              label="Existing Project (optional)"
              placeholder="Select a project to fill in its details"
              options={projects.map((p) => ({
                value: p.id,
                label: p.name,
                sublabel: p.clientName ?? undefined,
              }))}
              value={projectId}
              onChange={handleProjectChange}
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Project Name"
            placeholder="e.g. Community Health Outreach"
            value={form.name}
            onChange={(e) => {
              setNameError('');
              set('name', e.target.value);
            }}
            error={nameError}
          />
          <ProjectClientSelect
            hiddenIds={archivedClients}
            label="Donor / Client"
            placeholder="Select or add a donor or client"
            value={form.donor ? clientValue(form.donor.source, form.donor.id) : ''}
            selected={form.donor}
            onChange={(_, donor) => set('donor', donor)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 items-start">
          <SearchSelect
            label="Project Manager"
            placeholder="Select a project manager"
            options={employeeOptions}
            value={form.managerId}
            onChange={(managerId) => set('managerId', managerId)}
          />
          <MultiSelect
            label="Members"
            placeholder="Select members"
            options={memberOptions}
            value={memberIds}
            onChange={setPickedMembers}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <DatePicker
            label="Start Date"
            value={form.startDate}
            onChange={(startDate) => {
              setDateError('');
              set('startDate', startDate);
            }}
            error={dateError && !form.startDate ? dateError : undefined}
          />
          <DatePicker
            label="End Date"
            value={form.endDate}
            onChange={(endDate) => {
              setDateError('');
              set('endDate', endDate);
            }}
            error={
              endsBeforeStart
                ? 'Ends before it starts'
                : dateError && !form.endDate
                  ? dateError
                  : undefined
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {showMoney && (
            <NumberField
              label="Budget (GHS)"
              value={form.budget}
              onChange={(budget) => set('budget', budget)}
            />
          )}
          <NumberField
            label="Estimated Time (hours)"
            value={form.estimatedHours}
            onChange={(estimatedHours) => set('estimatedHours', estimatedHours)}
          />
          {showMoney && (
            // Worked out from the two before it, so it can't be typed.
            <NumberField label="Rate (GHS per hour)" value={rate} onChange={() => {}} disabled />
          )}
        </div>
      </div>
    </SidePanel>
  );
}
