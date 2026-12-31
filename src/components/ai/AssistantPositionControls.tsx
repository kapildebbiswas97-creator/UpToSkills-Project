import React from 'react';
import type { AssistantPositionPreset } from '../../services/assistantPosition';

const presets: Array<{ value: AssistantPositionPreset; label: string }> = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'center', label: 'Center' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' }
];

interface AssistantPositionControlsProps {
  onSelect: (preset: AssistantPositionPreset) => void;
  onClose: () => void;
  id: string;
}

export const AssistantPositionControls: React.FC<AssistantPositionControlsProps> = ({ onSelect, onClose, id }) => (
  <div id={id} role="group" aria-label="Choose assistant position" className="assistant-position-controls flex flex-wrap items-center gap-1.5 border-b border-gray-700 bg-gray-900/90 px-3 py-2">
    {presets.map(({ value, label }) => (
      <button
        key={value}
        type="button"
        onClick={() => {
          onSelect(value);
          onClose();
        }}
        className="assistant-position-choice min-h-8 flex-1 rounded-lg border border-gray-700 bg-gray-800 px-2 py-1 text-[10px] font-semibold text-gray-200 transition-colors hover:bg-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
      >
        {label}
      </button>
    ))}
  </div>
);
