import {
  Apple,
  Candy,
  Coffee,
  Cookie,
  CupSoda,
  GlassWater,
  Leaf,
  Milk,
  Package,
  Pizza,
  Popcorn,
  Soup,
  Wheat,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  Apple,
  Candy,
  Coffee,
  Cookie,
  CupSoda,
  GlassWater,
  Leaf,
  Milk,
  Pizza,
  Popcorn,
  Soup,
  Wheat,
};

export function ProductIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Package;
  return <Icon className={className} aria-hidden />;
}
