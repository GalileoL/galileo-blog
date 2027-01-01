export const fieldDefaults = {
  amplitude: 0.85,
  frequency: 2.4,
  separation: 2.8,
};
export type FieldParams = typeof fieldDefaults;

export const fieldBounds = 5.2;
export const phaseSpeed = 1.65;

/** Superpose two waves after subtracting their common time phase. */
export function combineWaves(left: number, right: number) {
  return (Math.sin(left) + Math.sin(right)) * 0.5;
}

/** Two equal radial waves with source positions (-separation/2, 0) and (+separation/2, 0). */
export function surfaceHeight(x: number, z: number, phase: number, params: FieldParams) {
  const offset = params.separation / 2;
  const left = Math.hypot(x + offset, z);
  const right = Math.hypot(x - offset, z);
  return params.amplitude * combineWaves(params.frequency * left - phase, params.frequency * right - phase);
}
