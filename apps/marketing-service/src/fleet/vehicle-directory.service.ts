import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { HrFleetClient, HrVehicleAsset } from './hr-fleet.client';

/** What a screen needs to show a vehicle. */
export interface VehicleInfo {
  assetId: string;
  /** "Make Model" when the fleet details are filled in, otherwise the HR asset name. */
  name: string;
  assetNumber: string;
  /** The plate number, kept on the HR asset. Null when none was entered. */
  registrationNumber: string | null;
}

/** The registration number HR holds for a vehicle asset (its "serial number" field). */
export const registrationOf = (
  asset: Pick<HrVehicleAsset, 'serialNumber'>,
): string | null => asset.serialNumber?.trim() || null;

/**
 * The one place that answers "what do we show for this vehicle?". The HR asset is the source of
 * truth, read live, so a plate corrected in asset management shows everywhere at once. Requests
 * keep a name/number snapshot from when they were approved; screens use this instead and only
 * fall back to the snapshot (see `viewOf`) when HR can't be reached.
 */
@Injectable()
export class VehicleDirectory {
  private readonly logger = new Logger(VehicleDirectory.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly hr: HrFleetClient,
  ) {}

  /**
   * Looks up many vehicles with a single HR call. Never throws: if HR is down the map is empty
   * and callers fall back to what they already have, so requests and trips still load.
   */
  async describe(
    tenantId: string,
    assetIds: Array<string | null | undefined>,
  ): Promise<Map<string, VehicleInfo>> {
    const ids = [...new Set(assetIds.filter((id): id is string => !!id))];
    if (ids.length === 0) return new Map();
    try {
      const [assets, details] = await Promise.all([
        this.hr.listVehicles(tenantId, { ids }),
        this.prisma.marketingFleetVehicle.findMany({
          where: { tenantId, assetId: { in: ids } },
          select: { assetId: true, make: true, model: true },
        }),
      ]);
      const detailsByAsset = new Map(details.map((row) => [row.assetId, row]));
      return new Map(
        assets.map((asset) => {
          const fleet = detailsByAsset.get(asset.id);
          return [
            asset.id,
            {
              assetId: asset.id,
              name: fleet ? `${fleet.make} ${fleet.model}` : asset.name,
              assetNumber: asset.assetNumber,
              registrationNumber: registrationOf(asset),
            },
          ] as const;
        }),
      );
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'unexpected error';
      this.logger.warn(`Vehicle details unavailable from HR: ${reason}`);
      return new Map();
    }
  }
}

/**
 * A vehicle as a screen should show it: live details when HR answered, otherwise the snapshot
 * saved on the request, with no registration number.
 */
export function viewOf(
  snapshot: {
    assetId: string;
    name: string | null;
    assetNumber: string | null;
  },
  info: VehicleInfo | undefined,
) {
  return {
    assetId: snapshot.assetId,
    name: info?.name ?? snapshot.name,
    assetNumber: info?.assetNumber ?? snapshot.assetNumber,
    registrationNumber: info?.registrationNumber ?? null,
  };
}
