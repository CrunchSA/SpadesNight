export type SeatIndex = 0 | 1 | 2 | 3;

export type SeatName = 'North' | 'East' | 'South' | 'West';
export type RelativePosition = 'south' | 'west' | 'north' | 'east';
export type Team = 'NS' | 'EW';

export const SEAT_NAMES: Record<SeatIndex, SeatName> = {
  0: 'North',
  1: 'East',
  2: 'South',
  3: 'West',
};

export const ALL_SEATS: SeatIndex[] = [0, 1, 2, 3];

export function getSeatTeam(seat: SeatIndex): Team {
  return seat === 0 || seat === 2 ? 'NS' : 'EW';
}

export function getPartnerSeat(seat: SeatIndex): SeatIndex {
  return ((seat + 2) % 4) as SeatIndex;
}

export function nextSeat(seat: SeatIndex, step = 1): SeatIndex {
  return (((seat + step) % 4 + 4) % 4) as SeatIndex;
}

/**
 * Rotates a target seat relative to the viewing player so the viewer
 * is always anchored at the bottom ('south'), with clockwise seats
 * at 'west' (+1), 'north' (+2 / partner), and 'east' (+3).
 */
export function getRelativePosition(
  viewerSeat: SeatIndex,
  targetSeat: SeatIndex
): RelativePosition {
  const offset = ((targetSeat - viewerSeat) % 4 + 4) % 4;
  switch (offset) {
    case 0:
      return 'south';
    case 1:
      return 'west';
    case 2:
      return 'north';
    case 3:
      return 'east';
    default:
      return 'south';
  }
}
