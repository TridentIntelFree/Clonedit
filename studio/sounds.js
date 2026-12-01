// The sounds the studio offers. All of them are the CC0 kit in samples/jbh,
// synthesised for this project, so they can be sold and redistributed freely.
export const SAMPLE_BASE = '../samples/jbh/';

export const SOUNDS = [
  { id: 'kick_808', name: 'Kick 808', group: 'Kicks' },
  { id: 'kick_909', name: 'Kick 909', group: 'Kicks' },
  { id: 'kick_acoustic', name: 'Kick acoustic', group: 'Kicks' },
  { id: 'kick_tight', name: 'Kick tight', group: 'Kicks' },
  { id: 'snare_909', name: 'Snare 909', group: 'Snares & claps' },
  { id: 'snare_acoustic', name: 'Snare acoustic', group: 'Snares & claps' },
  { id: 'snare_tight', name: 'Snare tight', group: 'Snares & claps' },
  { id: 'snare_rim', name: 'Snare rim', group: 'Snares & claps' },
  { id: 'rimshot', name: 'Rimshot', group: 'Snares & claps' },
  { id: 'clap', name: 'Clap', group: 'Snares & claps' },
  { id: 'hat_closed', name: 'Hi-hat closed', group: 'Hats & cymbals' },
  { id: 'hat_closed_tight', name: 'Hi-hat tight', group: 'Hats & cymbals' },
  { id: 'hat_open', name: 'Hi-hat open', group: 'Hats & cymbals' },
  { id: 'ride', name: 'Ride', group: 'Hats & cymbals' },
  { id: 'crash', name: 'Crash', group: 'Hats & cymbals' },
  { id: 'shaker', name: 'Shaker', group: 'Percussion' },
  { id: 'tambourine', name: 'Tambourine', group: 'Percussion' },
  { id: 'clave', name: 'Clave', group: 'Percussion' },
  { id: 'cowbell', name: 'Cowbell', group: 'Percussion' },
  { id: 'conga_hi', name: 'Conga high', group: 'Percussion' },
  { id: 'conga_lo', name: 'Conga low', group: 'Percussion' },
  { id: 'tom_hi', name: 'Tom high', group: 'Toms' },
  { id: 'tom_mid', name: 'Tom mid', group: 'Toms' },
  { id: 'tom_lo', name: 'Tom low', group: 'Toms' },
  { id: 'bass808_C1', name: '808 bass C', group: 'Bass' },
  { id: 'bass808_E1', name: '808 bass E', group: 'Bass' },
  { id: 'bass808_G1', name: '808 bass G', group: 'Bass' },
];

export const soundById = id => SOUNDS.find(s => s.id === id) || SOUNDS[0];

// Starting points. Each row: [sound, 16 steps], where x = accented hit,
// o = normal hit, . = rest.
export const STARTERS = [
  { id: 'empty', name: 'Empty', bpm: 110, swing: 0, rows: [
    ['kick_909', '................'],
    ['snare_909', '................'],
    ['hat_closed', '................'],
    ['clap', '................'],
  ] },
  { id: 'house', name: 'House', bpm: 124, swing: 10, rows: [
    ['kick_909', 'x...x...x...x...'],
    ['clap', '....x.......x...'],
    ['hat_closed', '..o...o...o...o.'],
    ['hat_open', '......o.......o.'],
    ['shaker', 'oooooooooooooooo'],
  ] },
  { id: 'boombap', name: 'Boom bap', bpm: 90, swing: 55, rows: [
    ['kick_acoustic', 'x......o..x.....'],
    ['snare_acoustic', '....x.......x...'],
    ['hat_closed', 'x.o.x.o.x.o.x.o.'],
    ['tambourine', '....o.......o..o'],
  ] },
  { id: 'trap', name: 'Trap', bpm: 140, swing: 0, rows: [
    ['kick_808', 'x......x..x.....'],
    ['bass808_C1', 'x......o..o.....'],
    ['snare_tight', '........x.......'],
    ['hat_closed_tight', 'xoooxoooxoxoxooo'],
    ['clap', '........x.......'],
  ] },
  { id: 'breaks', name: 'Breakbeat', bpm: 100, swing: 20, rows: [
    ['kick_acoustic', 'x.x.......xo....'],
    ['snare_acoustic', '....x..o.o..x..o'],
    ['ride', 'o.o.o.o.o.o.o.o.'],
    ['crash', 'x...............'],
  ] },
  { id: 'clave', name: 'Clave groove', bpm: 105, swing: 0, rows: [
    ['clave', 'x..x..x...x.x...'],
    ['conga_hi', '..o...oo..o...o.'],
    ['conga_lo', 'o.....o.o.....o.'],
    ['kick_tight', 'x.......x.......'],
    ['shaker', 'xoooxoooxoooxooo'],
  ] },
];
