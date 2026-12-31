import React from 'react';

interface AssistantMascotProps {
  scopeLabel: string;
  size?: number;
  variant?: 'internal' | 'launcher';
}

interface AssistantMascotIntroProps {
  id: string;
  placement: 'left' | 'right' | 'above' | 'below';
  verticalAlign?: 'bottom' | 'top';
  onDismiss: () => void;
  onStartChat: () => void;
}

export function readMascotIntroSeen(storageKey: string): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return false;
    }
    return window.localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

export function persistMascotIntroSeen(storageKey: string): void {
  try {
    if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
      return;
    }
    window.localStorage.setItem(storageKey, '1');
  } catch {
    // Storage can be unavailable in private browsing or restricted embeds.
  }
}

export function computeMascotIntroPlacement(
  position: { left: number; top: number } | null,
  viewport: { width: number; height: number }
): { placement: 'left' | 'right' | 'above' | 'below'; verticalAlign: 'bottom' | 'top' } {
  const launcherWidth = 104;
  const edgeMargin = 16;
  const launcherLeft = position ? position.left : Math.max(edgeMargin, viewport.width - launcherWidth - edgeMargin);
  const launcherTop = position ? position.top : Math.max(edgeMargin, viewport.height - 114 - edgeMargin);
  const spaceLeft = launcherLeft - 12;
  const spaceRight = viewport.width - (launcherLeft + launcherWidth) - 12;
  const verticalAlign: 'bottom' | 'top' = launcherTop < 185 ? 'top' : 'bottom';

  if (spaceLeft >= 230 && (spaceLeft >= spaceRight || spaceRight < 230)) {
    return { placement: 'left', verticalAlign };
  }
  if (spaceRight >= 230) {
    return { placement: 'right', verticalAlign };
  }
  return {
    placement: launcherTop >= 190 ? 'above' : 'below',
    verticalAlign
  };
}

const ChatBubbleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    aria-hidden="true"
    className={className}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v5A2.5 2.5 0 0 1 13.5 13H9l-3.5 3v-3H6.5A2.5 2.5 0 0 1 4 10.5v-5Z"
    />
  </svg>
);

const StarIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7Z" />
  </svg>
);

const MascotImages: React.FC<{ size: number }> = ({ size }) => (
  <>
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
  </>
);

export const AssistantMascot: React.FC<AssistantMascotProps> = ({
  scopeLabel,
  size = 57,
  variant = 'internal'
}) => {
  if (variant !== 'launcher') {
    return (
      <span
        className="assistant-mascot-static-shell"
        role="img"
        aria-label={`${scopeLabel} mascot`}
        style={{ width: size, height: size }}
      >
        <MascotImages size={size} />
      </span>
    );
  }

  const stageSize = 70;
  const mascotSize = 56;

  return (
    <span className="assistant-mascot-launcher-composition">
      <span className="assistant-mascot-launcher-root" style={{ width: stageSize, height: stageSize }}>
        <span className="assistant-launcher-aura" aria-hidden="true" />
        <span className="assistant-launcher-depth-shadow" aria-hidden="true" />
        <span className="assistant-launcher-glass-rim" aria-hidden="true" />
        <span className="assistant-launcher-medallion" aria-hidden="true" />
        <StarIcon className="assistant-launcher-star-glow assistant-launcher-star-glow-1" />
        <StarIcon className="assistant-launcher-star-glow assistant-launcher-star-glow-2" />
        <StarIcon className="assistant-launcher-star-glow assistant-launcher-star-glow-3" />
        <span className="assistant-mascot-launcher-float" style={{ width: mascotSize, height: mascotSize }}>
          <span
            className="assistant-mascot-static-shell assistant-mascot-launcher-shell"
            role="img"
            aria-label={`${scopeLabel} mascot`}
            style={{ width: mascotSize, height: mascotSize }}
          >
            <MascotImages size={mascotSize} />
          </span>
        </span>
        <span className="assistant-launcher-chat-symbol" aria-hidden="true">
          <ChatBubbleIcon className="w-3 h-3" />
        </span>
      </span>
      <span className="assistant-launcher-identity-pill" aria-hidden="true">
        <span className="assistant-launcher-identity-brand">UpToSkills AI</span>
        <span className="assistant-launcher-identity-role">Assistant</span>
      </span>
    </span>
  );
};

export const AssistantMascotIntro: React.FC<AssistantMascotIntroProps> = ({
  id,
  placement,
  verticalAlign = 'bottom',
  onDismiss,
  onStartChat
}) => (
  <div
    id={id}
    role="region"
    aria-label="UpToSkills AI Assistant introduction"
    className={`assistant-mascot-intro assistant-mascot-intro-${placement}${verticalAlign === 'top' ? ' assistant-mascot-intro-align-top' : ''}`}
  >
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss assistant introduction"
      title="Dismiss"
      className="assistant-mascot-intro-close"
    >
      <span aria-hidden="true">&times;</span>
    </button>
    <div className="assistant-mascot-intro-header">
      <span className="assistant-mascot-intro-icon-badge" aria-hidden="true">
        <ChatBubbleIcon className="w-3.5 h-3.5" />
      </span>
      <div className="assistant-mascot-intro-identity">
        <span className="assistant-mascot-intro-brand-line">UpToSkills AI</span>
        <span className="assistant-mascot-intro-role-line">Assistant</span>
      </div>
    </div>
    <strong className="assistant-mascot-intro-title">Hey! I&apos;m your UpToSkills AI Assistant.</strong>
    <span className="assistant-mascot-intro-body">
      Your companion for internship tasks, projects and learning.
    </span>
    <div className="assistant-mascot-intro-footer">
      <button
        type="button"
        onClick={onStartChat}
        className="assistant-mascot-chat-cta"
      >
        <ChatBubbleIcon className="w-3.5 h-3.5 shrink-0" />
        <span>Tap to chat.</span>
      </button>
      <span className="assistant-mascot-chat-hint">Click mascot to open</span>
    </div>
  </div>
);
