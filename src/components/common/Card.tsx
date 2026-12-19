import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  hoverEffect?: boolean;
  borderVariant?: 'default' | 'subtle' | 'glow-blue' | 'glow-orange';
}

export const Card: React.FC<CardProps> = ({
  children,
  hoverEffect = true,
  borderVariant = 'default',
  className = '',
  ...props
}) => {
  const borderClasses = {
    default: 'border-gray-800',
    subtle: 'border-gray-800/60',
    'glow-blue': 'border-blue-500/40 hover:border-blue-500/80 hover:shadow-blue-900/20',
    'glow-orange': 'border-orange-500/40 hover:border-orange-500/80 hover:shadow-orange-950/20'
  };

  const hoverClass = hoverEffect
    ? 'hover:-translate-y-1 hover:border-gray-700 transition-all duration-200 hover:shadow-xl'
    : '';

  return (
    <div
      className={`glass-surface rounded-2xl border p-5 md:p-6 shadow-md ${borderClasses[borderVariant]} ${hoverClass} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};
