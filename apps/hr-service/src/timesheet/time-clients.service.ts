import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { TimeClientProfile } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { FieldEncryptionService } from '../crypto/field-encryption.service';
import { HR_PERMISSION_DENY_MESSAGE } from '../auth/access-scope';
import { timeAccess } from './time-access';
import { SaveTimeClientProfileDto } from './dto/time-client.dto';

/** Time Sheet's own details for the donors and clients, whose names are project management's. */
@Injectable()
export class TimeClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: FieldEncryptionService,
  ) {}

  private serialize(profile: TimeClientProfile) {
    return {
      clientId: profile.clientId,
      businessType: profile.businessType ?? '',
      country: profile.country ?? '',
      address: profile.address ?? '',
      contactPerson: profile.contactPerson ?? '',
      phone: this.encryption.decrypt(profile.phone) ?? '',
      archived: profile.isArchived,
    };
  }

  /** Empty for those with nothing to do with programmes, who only meet clients by name. */
  async findAll(tenantId: string, user: RequestUser) {
    if (!timeAccess.seeClients(user)) return [];
    const profiles = await this.prisma.timeClientProfile.findMany({
      where: { tenantId },
    });
    return profiles.map((p) => this.serialize(p));
  }

  /** Only the details sent are changed. */
  async save(
    tenantId: string,
    user: RequestUser,
    clientId: string,
    dto: SaveTimeClientProfileDto,
  ) {
    if (!timeAccess.editClients(user)) {
      throw new ForbiddenException(HR_PERMISSION_DENY_MESSAGE);
    }
    const client = await this.prisma.projectClient.findFirst({
      where: { id: clientId, tenantId },
      select: { id: true },
    });
    if (!client) throw new NotFoundException('Donor or client not found');

    const text = (value: string | undefined) =>
      value === undefined ? undefined : value.trim() || null;
    const phone = text(dto.phone);
    const data = {
      businessType: text(dto.businessType),
      country: text(dto.country),
      address: text(dto.address),
      contactPerson: text(dto.contactPerson),
      phone: this.encryption.encrypt(phone),
      isArchived: dto.archived,
    };
    const profile = await this.prisma.timeClientProfile.upsert({
      where: { tenantId_clientId: { tenantId, clientId } },
      create: { tenantId, clientId, ...data },
      update: data,
    });
    return this.serialize(profile);
  }
}
