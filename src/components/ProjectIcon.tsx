import React from 'react';
import {
  Folder,
  Rocket,
  Cpu,
  Code2,
  Layers,
  Sparkles,
  Terminal,
  BookOpen,
  Globe,
  Shield,
  Database,
  Briefcase,
} from 'lucide-react';
import { hexToRgba } from '../utils';

interface ProjectIconProps {
  icon?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  withBadge?: boolean;
}

const ICON_MAP: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  folder: Folder,
  rocket: Rocket,
  cpu: Cpu,
  code: Code2,
  layers: Layers,
  sparkles: Sparkles,
  terminal: Terminal,
  book: BookOpen,
  globe: Globe,
  shield: Shield,
  database: Database,
  briefcase: Briefcase,
};

export const ProjectIcon: React.FC<ProjectIconProps> = ({
  icon = 'folder',
  color = '#2563eb',
  size = 'sm',
  withBadge = true,
}) => {
  const IconComp = ICON_MAP[icon] || Folder;

  const sizeClass = {
    xs: 'w-3.5 h-3.5',
    sm: 'w-4 h-4',
    md: 'w-5 h-5',
    lg: 'w-6 h-6',
  }[size];

  const badgeClass = {
    xs: 'w-5 h-5 rounded-md',
    sm: 'w-6 h-6 rounded-md',
    md: 'w-9 h-9 rounded-xl',
    lg: 'w-11 h-11 rounded-2xl',
  }[size];

  if (!withBadge) {
    return <IconComp className={sizeClass} style={{ color }} />;
  }

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 ${badgeClass}`}
      style={{
        backgroundColor: hexToRgba(color, 0.14),
        color,
      }}
    >
      <IconComp className={sizeClass} />
    </span>
  );
};
