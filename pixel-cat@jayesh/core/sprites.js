// Pure data — no GNOME/GJS imports allowed anywhere under core/.
export const SHEET = {cols: 8, rows: 4, frame: 32};

// frames: [col, row] cells in the sheet; rate: ticks each frame is shown.
// Coordinates converted from oneko.js's negative CSS background positions.
export const ANIMATIONS = {
  sit:          {rate: 1, frames: [[3, 3]]},
  alert:        {rate: 1, frames: [[7, 3]]},
  scratch:      {rate: 1, frames: [[5, 0], [6, 0], [7, 0]]},
  scratchWallN: {rate: 1, frames: [[0, 0], [0, 1]]},
  scratchWallS: {rate: 1, frames: [[7, 1], [6, 2]]},
  scratchWallE: {rate: 1, frames: [[2, 2], [2, 3]]},
  scratchWallW: {rate: 1, frames: [[4, 0], [4, 1]]},
  pawTap:       {rate: 1, frames: [[5, 0], [6, 0]]},
  work:         {rate: 3, frames: [[5, 0], [6, 0]]},  // steady paw taps: "on it"
  yawn:         {rate: 1, frames: [[3, 2]]},
  sleep:        {rate: 4, frames: [[2, 0], [2, 1]]},
  N:            {rate: 1, frames: [[1, 2], [1, 3]]},
  NE:           {rate: 1, frames: [[0, 2], [0, 3]]},
  E:            {rate: 1, frames: [[3, 0], [3, 1]]},
  SE:           {rate: 1, frames: [[5, 1], [5, 2]]},
  S:            {rate: 1, frames: [[6, 3], [7, 2]]},
  SW:           {rate: 1, frames: [[5, 3], [6, 1]]},
  W:            {rate: 1, frames: [[4, 2], [4, 3]]},
  NW:           {rate: 1, frames: [[1, 0], [1, 1]]},
};
