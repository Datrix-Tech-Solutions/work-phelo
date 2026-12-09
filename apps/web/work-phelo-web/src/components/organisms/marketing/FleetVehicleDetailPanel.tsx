'use client';

import { useState } from 'react';
import { TabBar } from '@/components/molecules/shared/TabBar';
import { FleetServiceTab } from '@/components/organisms/marketing/FleetServiceTab';
import { TripsPanelBody, type TripHistory } from '@/components/organisms/marketing/TripsPanel';
import { SidePanel } from '@/components/organisms/shared/SidePanel';
import type { FleetVehicle } from '@/types/marketing';

const TABS = [
  { key: 'trips', label: 'Trips' },
  { key: 'service', label: 'Maintenance & Repairs' },
];

interface Props {
  /** The panel is open while this is set. */
  vehicle: FleetVehicle | null;
  /** Without edit permission the maintenance history is read-only. */
  canEdit: boolean;
  /** Past trips for this vehicle. */
  tripHistory: TripHistory;
  onClose: () => void;
}

function VehicleTabs({
  vehicle,
  canEdit,
  tripHistory,
}: Omit<Props, 'vehicle' | 'onClose'> & { vehicle: FleetVehicle }) {
  const [tab, setTab] = useState('trips');
  return (
    <div className="flex flex-col gap-4">
      <TabBar tabs={TABS} activeTab={tab} onTabChange={setTab} className="-mt-1" />
      {tab === 'trips' ? (
        <TripsPanelBody
          trips={vehicle.trips.map((trip) => ({
            ...trip,
            with: trip.selfDriven
              ? `Self-driven by ${trip.requesterName}`
              : trip.driverName
                ? `Driver: ${trip.driverName}`
                : null,
          }))}
          totalCount={vehicle.tripCount}
          history={tripHistory}
        />
      ) : (
        <FleetServiceTab vehicle={vehicle} canEdit={canEdit} />
      )}
    </div>
  );
}

/** What opens when a vehicle card is selected: its trips and its maintenance & repairs, in tabs. */
export function FleetVehicleDetailPanel({ vehicle, canEdit, tripHistory, onClose }: Props) {
  return (
    <SidePanel
      isOpen={vehicle !== null}
      onClose={onClose}
      title={
        vehicle
          ? vehicle.make && vehicle.model
            ? `${vehicle.make} ${vehicle.model}`
            : vehicle.name
          : ''
      }
      description={vehicle ? (vehicle.registrationNumber ?? 'No registration number') : undefined}
    >
      {/* Keyed so every vehicle opens on the Trips tab with a blank maintenance form. */}
      {vehicle && (
        <VehicleTabs
          key={vehicle.assetId}
          vehicle={vehicle}
          canEdit={canEdit}
          tripHistory={tripHistory}
        />
      )}
    </SidePanel>
  );
}
