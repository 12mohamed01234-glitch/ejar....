import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ApartmentRecord,
  ListingCategory,
} from '../lib/validation';

export interface InteractiveLeafletMapProps {
  apartments: ApartmentRecord[];
  selectedPinId: string | null;
  onSelectPin: (aptId: string) => void;
  onSelectApartment: (apt: ApartmentRecord) => void;
  cameraTarget: { lat: number; lng: number; zoom: number; nonce: number } | null;
  heatmapEnabled?: boolean;
  heatmapPoints?: Array<{ lat: number; lng: number; weight: number }>;
  lang: 'ar' | 'en';
}

const CATEGORY_COLORS: Record<ListingCategory, string> = {
  family_apartment: '#2563eb', // blue
  whole_house: '#0d9488', // teal
  hotel_room: '#d97706', // amber
  industrial_factory: '#475569', // slate
  student_housing: '#059669', // emerald
};

function formatCompactPrice(price: number, lang: 'ar' | 'en'): string {
  if (price >= 1_000_000) {
    const val = (price / 1_000_000).toFixed(1);
    return lang === 'ar' ? `${val}م` : `${val}M`;
  }
  if (price >= 1_000) {
    const val = (price / 1_000).toFixed(0);
    return lang === 'ar' ? `${val} ألف` : `${val}k`;
  }
  return String(price);
}

export const InteractiveLeafletMap: React.FC<InteractiveLeafletMapProps> = ({
  apartments,
  selectedPinId,
  onSelectPin,
  onSelectApartment,
  cameraTarget,
  heatmapEnabled = false,
  heatmapPoints = [],
  lang,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const heatmapLayerRef = useRef<L.LayerGroup | null>(null);
  const [mapLoadError, setMapLoadError] = useState(false);

  // Initialize Map
  useEffect(() => {
    if (!containerRef.current || mapInstanceRef.current) return;

    try {
      const map = L.map(containerRef.current, {
        center: [28.8, 31.0], // Egypt Overview
        zoom: 6,
        minZoom: 5,
        maxZoom: 18,
        zoomControl: true,
        attributionControl: false,
      });

      // High quality, 100% free OpenStreetMap tiles with zero API key requirement & zero watermark
      const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors',
      });

      let tileFailures = 0;
      tileLayer.on('tileerror', () => {
        tileFailures += 1;
        if (tileFailures >= 3) {
          setMapLoadError(true);
        }
      });
      tileLayer.on('load', () => {
        tileFailures = 0;
        setMapLoadError(false);
      });

      tileLayer.addTo(map);

      markersLayerRef.current = L.layerGroup().addTo(map);
      heatmapLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;

      // Ensure map tiles recalculate bounds properly on initial layout
      setTimeout(() => {
        map.invalidateSize();
      }, 200);

      return () => {
        map.remove();
        mapInstanceRef.current = null;
      };
    } catch (err) {
      console.error('[InteractiveLeafletMap] Map initialization failed:', err);
      setMapLoadError(true);
    }
  }, []);

  // Handle Camera FlyTo Target
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !cameraTarget) return;
    map.flyTo([cameraTarget.lat, cameraTarget.lng], cameraTarget.zoom, {
      duration: 1.2,
      easeLinearity: 0.25,
    });
  }, [cameraTarget]);

  // Render District Area Clusters & Approximate Neighborhood Circles (never exact unit pins before payment)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const groups = new Map<string, { governorate: string; district: string; apts: ApartmentRecord[] }>();
    apartments.forEach((apt) => {
      const gov = String(apt.governorate || '').trim();
      const dist = String(apt.district || '').trim() || gov;
      const key = `${gov}::${dist}`;
      const existing = groups.get(key);
      if (existing) existing.apts.push(apt);
      else groups.set(key, { governorate: gov, district: dist, apts: [apt] });
    });

    groups.forEach((group) => {
      const count = group.apts.length;
      const avgLat = group.apts.reduce((s, a) => s + a.lat, 0) / count;
      const avgLng = group.apts.reduce((s, a) => s + a.lng, 0) / count;
      // Snap coordinates to ~1km grid so exact unit location is never exposed publicly
      const areaLat = Math.round(avgLat * 100) / 100;
      const areaLng = Math.round(avgLng * 100) / 100;
      const hasSelected = group.apts.some((a) => a.id === selectedPinId);

      // Approximate neighborhood radius circle
      const areaCircle = L.circle([areaLat, areaLng], {
        color: hasSelected ? '#1d4ed8' : '#2563eb',
        fillColor: '#3b82f6',
        fillOpacity: hasSelected ? 0.22 : 0.12,
        weight: hasSelected ? 2 : 1.5,
        dashArray: '5, 5',
        radius: 950,
      });
      layer.addLayer(areaCircle);

      const unitWord =
        lang === 'ar'
          ? count === 1
            ? '1 شقة'
            : count === 2
              ? 'شقتان'
              : `${count} شقق`
          : `${count} unit${count > 1 ? 's' : ''}`;

      const districtLabel = group.district.slice(0, 22);

      const clusterHtml = `
        <div style="
          display: flex;
          flex-direction: column;
          align-items: center;
          cursor: pointer;
          transform: ${hasSelected ? 'scale(1.12)' : 'scale(1)'};
          transition: transform 0.2s ease;
        ">
          <div style="
            background: ${hasSelected ? '#1d4ed8' : '#ffffff'};
            color: ${hasSelected ? '#ffffff' : '#0f172a'};
            border: 2px solid ${hasSelected ? '#ffffff' : '#2563eb'};
            padding: 4px 10px;
            border-radius: 9999px;
            font-size: 11px;
            font-weight: 800;
            box-shadow: 0 4px 10px rgba(15,23,42,0.18);
            white-space: nowrap;
            display: flex;
            align-items: center;
            gap: 6px;
          ">
            <span>${districtLabel}</span>
            <span style="
              background: ${hasSelected ? '#fbbf24' : '#dbeafe'};
              color: ${hasSelected ? '#0f172a' : '#1e40af'};
              padding: 1px 6px;
              border-radius: 9999px;
              font-size: 10px;
              font-weight: 800;
            ">${unitWord}</span>
          </div>
        </div>
      `;

      const clusterIcon = L.divIcon({
        html: clusterHtml,
        className: 'custom-leaflet-cluster',
        iconSize: [140, 32],
        iconAnchor: [70, 16],
      });

      const marker = L.marker([areaLat, areaLng], { icon: clusterIcon });

      marker.on('click', () => {
        onSelectPin(group.apts[0].id);
      });

      marker.on('dblclick', () => {
        onSelectApartment(group.apts[0]);
      });

      layer.addLayer(marker);
    });
  }, [apartments, selectedPinId, lang, onSelectPin, onSelectApartment]);

  // Render Heatmap Circles when enabled
  useEffect(() => {
    const layer = heatmapLayerRef.current;
    if (!layer) return;

    layer.clearLayers();

    if (!heatmapEnabled || heatmapPoints.length === 0) return;

    heatmapPoints.forEach((pt) => {
      const circle = L.circle([pt.lat, pt.lng], {
        color: '#e11d48',
        fillColor: '#f43f5e',
        fillOpacity: Math.min(0.65, Math.max(0.2, (pt.weight || 1) * 0.15)),
        radius: 12000,
        weight: 1,
      });
      layer.addLayer(circle);
    });
  }, [heatmapEnabled, heatmapPoints]);

  return (
    <div
      className="w-full h-full relative"
      style={{
        zIndex: 0,
        borderRadius: '0.75rem',
        overflow: 'hidden',
        minHeight: '260px',
      }}
    >
      <div ref={containerRef} className="w-full h-full" style={{ minHeight: '260px' }} />
      {mapLoadError && (
        <div className="absolute top-3 inset-x-3 z-[400] bg-amber-50/95 border border-amber-300 text-amber-950 rounded-xl px-3 py-2 text-xs font-semibold flex items-center justify-between gap-2 shadow-sm">
          <span>
            {lang === 'ar'
              ? 'تعذر تحميل بعض مربعات الخريطة بسبب بطء الشبكة — يمكنك تصفح الوحدات من القائمة كالمعتاد.'
              : 'Map tiles are taking longer to load due to slow network — you can browse units from the list normally.'}
          </span>
          <button
            type="button"
            onClick={() => {
              setMapLoadError(false);
              mapInstanceRef.current?.invalidateSize();
            }}
            className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold hover:bg-amber-100 shrink-0"
          >
            {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}
    </div>
  );
};
