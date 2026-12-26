"use client";

import Link from "next/link";

import { placeGroups } from "@/data/placeTypes";
import { useAppSelector } from "@/store/hooks";

const ExploreCategories = () => {
  const city = useAppSelector((s) => s.city.name);
  const district = useAppSelector((s) => s.location.district);
  const openMaps = (slug: string) => {
    const scope = district ? `${district} ${city}` : city;
    const url = `https://www.google.com/maps/search/${encodeURIComponent(`${slug} in ${scope}`)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      {placeGroups.map((group) => {
        const Icon = group.icon;
        return (
          <div key={group.title}>
            <div className="mb-4 flex items-center gap-2 text-lg font-semibold text-brand-dark-blue">
              {Icon ? <Icon size={18} strokeWidth={1.5} /> : null}
              <span>{group.title}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {group.items.map((item) => ['atm', 'saglik-ocaklari', 'kargo-teslimat-noktalari', 'ucretsiz-wifi-noktalari', 'halk-ekmek-bufeleri', 'taksi-duraklari', 'semt-pazarlari', 'yakindaki-kutuphaneler', 'yakindaki-kafeler', 'calisilabilecek-mekanlar'].includes(item.slug) ? (
                <Link key={item.slug} href={item.slug === 'atm' ? '/atmler' : '/' + item.slug}
                  className="rounded-full px-3 text-sm leading-relaxed text-brand-dark-blue">
                  {item.label}
                </Link>
              ) : (
                <button
                  key={item.slug}
                  onClick={() => openMaps(item.slug)}
                  className="text-left px-3  rounded-full"
                >
                  <div className="text-sm text-brand-dark-blue">{item.label}</div>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default ExploreCategories;
