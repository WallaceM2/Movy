export type DriverVehicleCategory = 'car' | 'motorcycle';
export type DriverVehicleStatus = 'draft' | 'removed';

export interface DriverVehicleCarSpecsInput {
  doorCount?: number | null;
  seatCount?: number | null;
  airConditioning?: boolean | null;
}

export interface DriverVehicleMotorcycleSpecsInput {
  displacementCc?: number | null;
}

export interface CreateDriverVehicleInput {
  category: DriverVehicleCategory;
  make: string;
  model: string;
  version: string;
  manufactureYear: number;
  modelYear: number;
  color: string;
  plate: string;
  carSpecs?: DriverVehicleCarSpecsInput | null;
  motorcycleSpecs?: DriverVehicleMotorcycleSpecsInput | null;
}

export interface UpdateDriverVehicleInput {
  make?: string;
  model?: string;
  version?: string;
  manufactureYear?: number;
  modelYear?: number;
  color?: string;
  plate?: string;
  carSpecs?: DriverVehicleCarSpecsInput | null;
  motorcycleSpecs?: DriverVehicleMotorcycleSpecsInput | null;
}

export interface DriverVehicleView {
  id: string;
  category: DriverVehicleCategory;
  make: string;
  model: string;
  version: string;
  manufactureYear: number;
  modelYear: number;
  color: string;
  plate: string;
  carSpecs: {
    doorCount: number | null;
    seatCount: number | null;
    airConditioning: boolean | null;
  } | null;
  motorcycleSpecs: { displacementCc: number | null } | null;
  status: DriverVehicleStatus;
  createdAt: Date;
  updatedAt: Date;
  removedAt: Date | null;
}

export interface DriverVehicleCreationResult {
  vehicle: DriverVehicleView;
  replayed: boolean;
}
