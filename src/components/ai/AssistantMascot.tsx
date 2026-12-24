import React from 'react';

interface AssistantMascotProps {
  scopeLabel: string;
  size?: number;
}

export const AssistantMascot: React.FC<AssistantMascotProps> = ({ scopeLabel, size = 57 }) => (
  <span
    className="assistant-mascot-static-shell"
    role="img"
    aria-label={`${scopeLabel} mascot`}
    style={{ width: size, height: size }}
  >
    <img
      src="/brand/mascot/uptoskills-owl-dark.png"
      alt=""
      aria-hidden="true"
      draggable="false"
      className="assistant-launcher-mascot assistant-launcher-mascot-dark"
      style={{ width: size, height: size }}
    />
    <img
      src="/brand/mascot/uptoskills-owl-light.png"
      alt=""
      aria-hidden="true"
      draggable="false"
      className="assistant-launcher-mascot assistant-launcher-mascot-light"
      style={{ width: size, height: size }}
    />
  </span>
);
