import { EmploymentType } from '@work-phelo/types';
import {
  CreateEmployeeSchema,
  CreateLeaveRequestSchema,
  LoginSchema,
  RegisterTenantSchema,
  UpdateTenantSchema,
} from './index';

const login = { email: 'henry@example.com', password: 'password123' };
const registration = {
  ...login,
  companyName: 'Example Company',
  country: 'GH',
  phone: '0240000000',
};
const guid = '11111111-1111-1111-1111-111111111111';
const employee = {
  firstName: 'Example',
  lastName: 'Employee',
  email: login.email,
  departmentId: guid,
  jobTitleId: '12345678-abcd-4abc-fabc-123456789abc',
  employmentType: EmploymentType.FULL_TIME,
  startDate: '2026-12-23T12:00Z',
  salary: 1000,
};
const leave = {
  leaveTypeId: guid,
  startDate: '2026-12-23T12:00:00Z',
  endDate: '2026-12-24T12:00:00.123Z',
};

describe('shared schema validation compatibility', () => {
  it('accepts logins with optional MFA and strips unknown keys', () => {
    expect(LoginSchema.parse({ ...login, role: 'admin' })).toEqual(login);
    expect(LoginSchema.parse({ ...login, mfaCode: '123456' })).toEqual({
      ...login,
      mfaCode: '123456',
    });
    for (const mfaCode of ['12345', '1234567', 123456, null]) {
      expect(LoginSchema.safeParse({ ...login, mfaCode }).success).toBe(false);
    }
  });

  it('preserves custom login validation messages', () => {
    const result = LoginSchema.safeParse({ email: 'invalid', password: 'short' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map(({ path, message }) => ({ path, message }))).toEqual([
        { path: ['email'], message: 'Invalid email address' },
        { path: ['password'], message: 'Password must be at least 8 characters' },
      ]);
    }
  });

  it('preserves registration validation and output', () => {
    expect(RegisterTenantSchema.parse({ ...registration, role: 'admin' })).toEqual(registration);
    for (const invalid of [
      { companyName: 'a' },
      { companyName: 'a'.repeat(101) },
      { email: 'invalid' },
      { password: 'short' },
      { country: 'GHA' },
      { phone: '123456789' },
      { phone: 240000000 },
    ]) {
      expect(RegisterTenantSchema.safeParse({ ...registration, ...invalid }).success).toBe(false);
    }
  });

  it('accepts existing GUID-shaped identifiers and all employment types', () => {
    expect(CreateEmployeeSchema.parse({ ...employee, unknown: true })).toEqual(employee);
    for (const employmentType of Object.values(EmploymentType)) {
      const input = { ...employee, employmentType, managerId: guid };
      expect(CreateEmployeeSchema.parse(input)).toEqual(input);
    }
    for (const invalid of [
      { departmentId: 'not-a-guid' },
      { jobTitleId: 'x'.repeat(36) },
      { managerId: null },
      { employmentType: 'UNKNOWN' },
      { firstName: '' },
      { lastName: 'x'.repeat(51) },
      { email: 'invalid' },
    ]) {
      expect(CreateEmployeeSchema.safeParse({ ...employee, ...invalid }).success).toBe(false);
    }
  });

  it('requires finite positive numeric salary without coercion', () => {
    expect(CreateEmployeeSchema.parse({ ...employee, salary: 0.01 }).salary).toBe(0.01);
    for (const salary of [0, -1, Infinity, -Infinity, NaN, '1000', null]) {
      expect(CreateEmployeeSchema.safeParse({ ...employee, salary }).success).toBe(false);
    }
  });

  it('preserves valid UTC date-time forms and rejects invalid forms', () => {
    for (const startDate of [
      '2026-12-23T12:00Z',
      '2026-12-23T12:00:00Z',
      '2026-12-23T12:00:00.1234Z',
      '2024-02-29T12:00Z',
    ]) {
      expect(CreateEmployeeSchema.parse({ ...employee, startDate }).startDate).toBe(startDate);
      expect(CreateLeaveRequestSchema.parse({ ...leave, startDate }).startDate).toBe(startDate);
    }
    for (const startDate of [
      '2026-12-23',
      '2026-12-23T12:00:00+00:00',
      '2026-12-23T12:00:00z',
      '2026-02-30T12:00Z',
      '2026-12-23T24:00:00Z',
    ]) {
      expect(CreateEmployeeSchema.safeParse({ ...employee, startDate }).success).toBe(false);
      expect(CreateLeaveRequestSchema.safeParse({ ...leave, startDate }).success).toBe(false);
    }
  });

  it('preserves leave notes and identifier validation', () => {
    expect(CreateLeaveRequestSchema.parse({ ...leave, extra: true })).toEqual(leave);
    const input = { ...leave, notes: 'n'.repeat(500) };
    expect(CreateLeaveRequestSchema.parse(input)).toEqual(input);
    for (const invalid of [
      { notes: 'n'.repeat(501) },
      { notes: null },
      { leaveTypeId: 'bad-guid' },
      { endDate: 'invalid' },
    ]) {
      expect(CreateLeaveRequestSchema.safeParse({ ...leave, ...invalid }).success).toBe(false);
    }
  });

  it('preserves partial tenant updates, URL output, and field bounds', () => {
    expect(UpdateTenantSchema.parse({ unknown: true })).toEqual({});
    const update = {
      name: 'Example',
      logo: ' https://example.com/logo.png ',
      subdomain: 'example',
    };
    expect(UpdateTenantSchema.parse(update)).toEqual(update);
    expect(UpdateTenantSchema.parse({ logo: 'mailto:admin@example.com' })).toEqual({
      logo: 'mailto:admin@example.com',
    });
    for (const invalid of [
      { name: 'a' },
      { name: 'x'.repeat(101) },
      { logo: 'not-a-url' },
      { logo: null },
      { subdomain: 'ab' },
      { subdomain: 'x'.repeat(51) },
    ]) {
      expect(UpdateTenantSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
