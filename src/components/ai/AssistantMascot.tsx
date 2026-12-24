import React from 'react';

interface AssistantMascotProps {
  scopeLabel: string;
}

export const AssistantMascot: React.FC<AssistantMascotProps> = ({ scopeLabel }) => (
  <span className="assistant-mascot-static-shell" role="img" aria-label={`${scopeLabel} mascot`}>
    <img
      src="/brand/mascot/uptoskills-owl-dark.png"
      alt=""
      aria-hidden="true"
      draggable="false"
      className="assistant-launcher-mascot assistant-launcher-mascot-dark"
    />
    <img
      src="/brand/mascot/uptoskills-owl-light.png"
      alt=""
      aria-hidden="true"
      draggable="false"
      className="assistant-launcher-mascot assistant-launcher-mascot-light"
    />
  </span>
);
