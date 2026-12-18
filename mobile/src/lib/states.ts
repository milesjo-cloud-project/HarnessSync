// Generated from harnesssync/states.py by mobile/scripts/build-shared.py. Do not edit by hand.

export type StateTheme = {
  name: string;
  tagline: string;
  emblem: string;
  color: string; // dark enough for white text
  accent: string;
  row: number; // tile position on the passport map
  col: number;
};

export const MAP_ROWS = 8;
export const MAP_COLS = 11;

export const STATES: Record<string, StateTheme> = {
  AK: { name: "Alaska", tagline: "Glaciers and big mountains", emblem: "🏔️", color: '#1f4e79', accent: '#9ec9ef', row: 0, col: 0 },
  ME: { name: "Maine", tagline: "Granite on the sea", emblem: "🦞", color: '#7a2e1f', accent: '#f2a487', row: 0, col: 10 },
  VT: { name: "Vermont", tagline: "Green Mountain crags", emblem: "🍁", color: '#2e5f2b', accent: '#e8a33d', row: 1, col: 9 },
  NH: { name: "New Hampshire", tagline: "The Granite State", emblem: "🗻", color: '#3d4f5c', accent: '#c9d6df', row: 1, col: 10 },
  WA: { name: "Washington", tagline: "Evergreens and alpine rock", emblem: "🌲", color: '#1d5c3a', accent: '#9fd3a8', row: 2, col: 0 },
  ID: { name: "Idaho", tagline: "Sawtooth peaks and City of Rocks", emblem: "⛰️", color: '#3e5a2a', accent: '#d6c27a', row: 2, col: 1 },
  MT: { name: "Montana", tagline: "Big Sky granite", emblem: "🦌", color: '#41566b', accent: '#e0b45c', row: 2, col: 2 },
  ND: { name: "North Dakota", tagline: "Badlands buttes", emblem: "🦬", color: '#6b4a2b', accent: '#e3c08f', row: 2, col: 3 },
  MN: { name: "Minnesota", tagline: "North Shore cliffs", emblem: "🛶", color: '#1f4f6e', accent: '#8ec5e8', row: 2, col: 4 },
  IL: { name: "Illinois", tagline: "Big city, big gyms", emblem: "🏙️", color: '#2c3e66', accent: '#a9b8e0', row: 2, col: 5 },
  WI: { name: "Wisconsin", tagline: "Devil's Lake quartzite", emblem: "🧀", color: '#7a4a12', accent: '#f2c14e', row: 2, col: 6 },
  MI: { name: "Michigan", tagline: "Great Lakes shores", emblem: "🌊", color: '#14507a', accent: '#7fc4ec', row: 2, col: 7 },
  NY: { name: "New York", tagline: "Gunks quartzite", emblem: "🍎", color: '#8a1f2b', accent: '#f29aa3', row: 2, col: 8 },
  RI: { name: "Rhode Island", tagline: "The Ocean State", emblem: "⛵", color: '#1d4d73', accent: '#f0c75e', row: 2, col: 9 },
  MA: { name: "Massachusetts", tagline: "Bay State crags", emblem: "⚓", color: '#243f66', accent: '#c7d3e6', row: 2, col: 10 },
  OR: { name: "Oregon", tagline: "Smith Rock and volcanic tuff", emblem: "🌋", color: '#8a3b16', accent: '#f5b183', row: 3, col: 0 },
  NV: { name: "Nevada", tagline: "Red Rock sandstone", emblem: "🌄", color: '#9b3324', accent: '#f6c08a', row: 3, col: 1 },
  WY: { name: "Wyoming", tagline: "Granite towers and cowboy country", emblem: "🤠", color: '#5c4630', accent: '#e6c79b', row: 3, col: 2 },
  SD: { name: "South Dakota", tagline: "Black Hills needles", emblem: "🌲", color: '#33503b', accent: '#c4d8a3', row: 3, col: 3 },
  IA: { name: "Iowa", tagline: "Fields and river bluffs", emblem: "🌽", color: '#6b5a12', accent: '#f3dc6b', row: 3, col: 4 },
  IN: { name: "Indiana", tagline: "Limestone country", emblem: "🏁", color: '#3b3b3b', accent: '#d9d9d9', row: 3, col: 5 },
  OH: { name: "Ohio", tagline: "Sandstone ledges", emblem: "🌰", color: '#7a3a1c', accent: '#e8b07f', row: 3, col: 6 },
  PA: { name: "Pennsylvania", tagline: "Boulders in the woods", emblem: "🔔", color: '#4a3a6b', accent: '#c9b8e8', row: 3, col: 7 },
  NJ: { name: "New Jersey", tagline: "The Garden State", emblem: "🍅", color: '#9a2a1f', accent: '#a8d98a', row: 3, col: 8 },
  CT: { name: "Connecticut", tagline: "Traprock ridges", emblem: "🍂", color: '#7a3f16', accent: '#efb06e', row: 3, col: 9 },
  CA: { name: "California", tagline: "Granite walls and desert boulders", emblem: "🌅", color: '#a4371b', accent: '#f7c46b', row: 4, col: 0 },
  UT: { name: "Utah", tagline: "Red rock and desert towers", emblem: "🏜️", color: '#a2401f', accent: '#f4b57c', row: 4, col: 1 },
  CO: { name: "Colorado", tagline: "Front Range granite", emblem: "🏔️", color: '#22487a', accent: '#f1c84b', row: 4, col: 2 },
  NE: { name: "Nebraska", tagline: "Sandhills and big skies", emblem: "🌾", color: '#6e5418', accent: '#ead48a', row: 4, col: 3 },
  MO: { name: "Missouri", tagline: "Ozark limestone", emblem: "🏞️", color: '#2f5a4a', accent: '#9fd0bb', row: 4, col: 4 },
  KY: { name: "Kentucky", tagline: "Red River Gorge sandstone", emblem: "🐎", color: '#1e4a7a', accent: '#a7c7ea', row: 4, col: 5 },
  WV: { name: "West Virginia", tagline: "New River Gorge sandstone", emblem: "⛏️", color: '#4a4a2a', accent: '#e3d27d', row: 4, col: 6 },
  VA: { name: "Virginia", tagline: "Blue Ridge crags", emblem: "🌄", color: '#2a4a6e', accent: '#b7cde8', row: 4, col: 7 },
  MD: { name: "Maryland", tagline: "Potomac gorge rock", emblem: "🦀", color: '#8a2f1c', accent: '#f0b04a', row: 4, col: 8 },
  DE: { name: "Delaware", tagline: "The First State", emblem: "🐓", color: '#2a4a66', accent: '#e7cf8f', row: 4, col: 9 },
  AZ: { name: "Arizona", tagline: "Desert granite and canyons", emblem: "🌵", color: '#99401f', accent: '#7fc9a3', row: 5, col: 1 },
  NM: { name: "New Mexico", tagline: "Desert basalt and high peaks", emblem: "🌶️", color: '#8f2a1e', accent: '#f2d06b', row: 5, col: 2 },
  KS: { name: "Kansas", tagline: "Wide open plains", emblem: "🌻", color: '#6b5212', accent: '#f5d24a', row: 5, col: 3 },
  AR: { name: "Arkansas", tagline: "Ozark sandstone bluffs", emblem: "🌳", color: '#2f5a2f', accent: '#b5d99a', row: 5, col: 4 },
  TN: { name: "Tennessee", tagline: "Plateau sandstone boulders", emblem: "🎸", color: '#6b2f4a', accent: '#e8a8c4', row: 5, col: 5 },
  NC: { name: "North Carolina", tagline: "Blue Ridge granite domes", emblem: "🌄", color: '#2a527a', accent: '#a8cbe8', row: 5, col: 6 },
  SC: { name: "South Carolina", tagline: "Palmettos and the crescent moon", emblem: "🌙", color: '#1f3f6b', accent: '#c9d7ef', row: 5, col: 7 },
  OK: { name: "Oklahoma", tagline: "Wichita Mountains granite", emblem: "🌪️", color: '#5a4a3a', accent: '#d8c3a5', row: 6, col: 3 },
  LA: { name: "Louisiana", tagline: "Bayou country", emblem: "🎷", color: '#4a2f6b', accent: '#e6c35c', row: 6, col: 4 },
  MS: { name: "Mississippi", tagline: "The Magnolia State", emblem: "🌸", color: '#6b2f55', accent: '#f2b8d6', row: 6, col: 5 },
  AL: { name: "Alabama", tagline: "Southern sandstone boulders", emblem: "🪨", color: '#7a2a2a', accent: '#e8b0a0', row: 6, col: 6 },
  GA: { name: "Georgia", tagline: "Peach State sandstone", emblem: "🍑", color: '#9a3a2a', accent: '#f7b98f', row: 6, col: 7 },
  HI: { name: "Hawaii", tagline: "Volcanic rock by the sea", emblem: "🌺", color: '#7a1f4a', accent: '#f5a3c7', row: 7, col: 0 },
  TX: { name: "Texas", tagline: "Hueco Tanks boulders", emblem: "⭐", color: '#7a2e1f', accent: '#e8c27a', row: 7, col: 3 },
  FL: { name: "Florida", tagline: "Flat land, tall gym walls", emblem: "🐊", color: '#1f5a4a', accent: '#f2b35c', row: 7, col: 8 },
};
