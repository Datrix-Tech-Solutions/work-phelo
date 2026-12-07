import { ForbiddenException } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { InviteUserDto, UserSystemRole } from './dto/invite-user.dto';

describe('UsersController.invite', () => {
  const invite = jest.fn();
  const controller = new UsersController({ invite } as unknown as UsersService);
  const base = { email: 'new@example.com', firstName: 'New', lastName: 'Hire' };
  const request = (role: string) =>
    ({
      user: { id: 'actor', tenantId: 'tenant', role },
    }) as unknown as Parameters<UsersController['invite']>[1];

  beforeEach(() => invite.mockReset());

  it.each<Partial<InviteUserDto>>([
    { role: UserSystemRole.TENANT_ADMIN },
    { permissionSetIds: ['9f45a607-5d5d-4d8d-bd8d-0caaf6bb13d2'] },
  ])('stops a non-administrator choosing access: %j', (extra) => {
    expect(() =>
      controller.invite({ ...base, ...extra }, request('EMPLOYEE')),
    ).toThrow(ForbiddenException);
    expect(invite).not.toHaveBeenCalled();
  });

  it.each<Partial<InviteUserDto>>([
    {},
    { role: UserSystemRole.EMPLOYEE, permissionSetIds: [] },
  ])('lets a non-administrator invite a plain employee: %j', (extra) => {
    void controller.invite({ ...base, ...extra }, request('EMPLOYEE'));
    expect(invite).toHaveBeenCalledTimes(1);
  });

  it.each(['TENANT_ADMIN', 'SUPER_ADMIN'])(
    'lets %s choose permission sets',
    (role) => {
      void controller.invite(
        { ...base, permissionSetIds: ['9f45a607-5d5d-4d8d-bd8d-0caaf6bb13d2'] },
        request(role),
      );
      expect(invite).toHaveBeenCalledTimes(1);
    },
  );
});
