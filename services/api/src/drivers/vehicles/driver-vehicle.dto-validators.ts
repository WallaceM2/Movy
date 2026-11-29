import { ValidatorConstraint, type ValidationArguments, type ValidatorConstraintInterface } from 'class-validator';
import type { DriverVehicleCategory } from './driver-vehicle.types.js';

interface VehicleSpecsValidationObject {
  category?: DriverVehicleCategory;
  carSpecs?: unknown;
  motorcycleSpecs?: unknown;
}

@ValidatorConstraint({ name: 'driverVehicleSpecsMatchCategory', async: false })
export class DriverVehicleSpecsMatchCategoryValidator implements ValidatorConstraintInterface {
  validate(category: unknown, args: ValidationArguments): boolean {
    const value = args.object as VehicleSpecsValidationObject;
    if (category === 'car') return value.motorcycleSpecs === undefined || value.motorcycleSpecs === null;
    if (category === 'motorcycle') return value.carSpecs === undefined || value.carSpecs === null;
    return false;
  }

  defaultMessage(): string {
    return 'Vehicle-specific fields must match the selected category.';
  }
}
