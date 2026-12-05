import Image from "next/image";

export const brandLogos = {
  full: "/brand/logo-full-v6.svg",
  icon: "/brand/logo-icon-v6.svg",
};

export function BrandLogo({ compact = false, decorative = false, className }: {
  compact?: boolean;
  decorative?: boolean;
  className?: string;
}) {
  return <Image
    src={compact ? brandLogos.icon : brandLogos.full}
    alt={decorative ? "" : "Tiếng Anh Cùng Gia Sư"}
    width={compact ? 68 : 270}
    height={68}
    className={className}
    unoptimized
  />;
}
