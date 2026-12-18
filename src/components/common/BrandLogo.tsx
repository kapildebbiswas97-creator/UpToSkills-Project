import React from 'react';

interface BrandLogoProps {
  className?: string;
  priority?: boolean;
}

/** The official wordmark uses a dark matte in the source PNG; keep its frame tight in either theme. */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = '', priority = false }) => (
  <span className="brand-logo-frame inline-flex max-w-full items-center justify-center overflow-hidden rounded-md shrink-0">
    <img
      src="/brand/uptoskills-logo.png"
      alt="UpToSkills — Let's Make Freshers Employable!"
      className={`block h-auto max-w-full object-contain ${className}`}
      width={230}
      height={58}
      loading={priority ? 'eager' : 'lazy'}
      {...({ fetchpriority: priority ? 'high' : 'auto' } as React.HTMLAttributes<HTMLImageElement>)}
      decoding="async"
    />
  </span>
);
