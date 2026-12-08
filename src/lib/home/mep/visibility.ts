// Pure zero-Three.js MEP visibility state shared across Studio, ElectricalPanel, Scene3D, and MepOverlay3D.
// Keeping this outside MepOverlay3D.tsx prevents Three.js / R3F / drei from leaking into initial Studio chunks.

export type MepVisibleSystems = {
  power: boolean;
  lighting: boolean;
  data: boolean;
  cold: boolean;
  hot: boolean;
  drain: boolean;
  heating: boolean;
  hvac: boolean;
};

export const DEFAULT_MEP_VISIBLE: MepVisibleSystems = {
  power: true,
  lighting: true,
  data: true,
  cold: true,
  hot: true,
  drain: true,
  heating: true,
  hvac: true,
};
