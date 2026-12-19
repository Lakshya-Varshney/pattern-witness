import type { PatternInput } from '../../src/core/model';

export const reviewedFixtures = {
  offCenterTurn: {
    width: '7',
    marker: '4',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: '2sc inc sc 3sc', expected: '8', replacement: '', mirror: false, edge: false, setup: 'uncounted' },
      { text: 'sc inc 2sc inc 3sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  unmatchedDecrease: {
    width: '10',
    marker: '5',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: 'dec sc inc 2sc inc 3sc', expected: '', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  localEditBreaksNextRow: {
    width: '8',
    marker: '7',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: 'inc 4sc inc 2sc', expected: '', replacement: '', mirror: false, edge: true, setup: 'uncounted' },
      { text: 'inc inc 8sc', expected: '', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  downstreamMarkerLoss: {
    width: '8',
    marker: '6',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: 'inc 3sc inc 3sc', expected: '10', replacement: '', mirror: false, edge: true, setup: 'uncounted' },
      { text: '2sc dec 6sc', expected: '9', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
      { text: '5sc inc 2sc inc', expected: '11', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  conflictingLocalRules: {
    width: '8',
    marker: '3',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: 'inc 5sc inc sc', expected: '', replacement: '', mirror: true, edge: true, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  eightStitchSymmetric: {
    width: '8',
    marker: '4',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: '2sc inc 2sc inc 2sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  eightStitchShifted: {
    width: '8',
    marker: '4',
    direction: 'ltr',
    confirmTurning: true,
    rows: [
      { text: '2sc inc 3sc inc sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,

  eightStitchShiftedRtl: {
    width: '8',
    marker: '4',
    direction: 'rtl',
    confirmTurning: true,
    rows: [
      { text: 'sc inc 3sc inc 2sc', expected: '10', replacement: '', mirror: true, edge: false, setup: 'uncounted' },
    ],
  } satisfies PatternInput,
};
