import { validDirectory, type DirectorySnapshot } from './operatorDirectory.ts';
export {
  toPlace as toCargo, findPlaces as findCargo, options, initialFilters,
  directoryTransitPoints as cargoTransitPoints, type DirectoryPlace as Cargo,
} from './operatorDirectory.ts';

export type CargoSnapshot = DirectorySnapshot<'cargo'>;
export function validCargo(input: unknown): input is CargoSnapshot {
  return validDirectory(input, 'cargo');
}
