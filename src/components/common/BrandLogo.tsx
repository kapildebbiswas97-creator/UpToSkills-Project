import React, { useEffect, useState } from 'react';

interface BrandLogoProps {
  className?: string;
  priority?: boolean;
}

function isLightThemeActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('light');
}

/**
 * Renders the UpToSkills logo cleanly for both Dark and Light themes without
 * changing dimensions or breaking standalone rendering outside ThemeProvider.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = '', priority = false }) => {
  const [isLight, setIsLight] = useState<boolean>(isLightThemeActive);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setIsLight(root.classList.contains('light'));
    sync();

    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return (
    <span className="brand-logo-frame inline-flex max-w-full items-center justify-center overflow-visible shrink-0">
      <img
        src={isLight ? '/brand/uptoskills-logo-light.png' : '/brand/uptoskills-logo.png'}
        alt="UpToSkills — Let's Make Freshers Employable!"
        className={`block h-auto max-w-full object-contain [image-rendering:auto] ${className}`}
        width={230}
        height={58}
        loading={priority ? 'eager' : 'lazy'}
        {...({ fetchpriority: priority ? 'high' : 'auto' } as React.HTMLAttributes<HTMLImageElement>)}
        decoding="async"
      />
    </span>
  );
};
