import { useState } from 'react';
import type { WidgetReaction } from '../types';
import defaultSheet from '../assets/amatta-pet.png?no-inline';
import { generatedCharacterSheet } from './character-image';
import './Widget.css';

export default function PetSprite({ image, reaction = null, label }: {
  image: string | null;
  reaction?: WidgetReaction | null;
  label?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [generated, setGenerated] = useState<{ source: string; sheet: string } | null>(null);
  const custom = image !== failedImage ? image : null;
  const sheet = custom ? (generated?.source === custom ? generated.sheet : null) : defaultSheet;
  const src = sheet ?? custom ?? defaultSheet;
  return <span className="widget-pet-sprite" data-frames={sheet ? 'sheet' : 'still'}
    data-pose={reaction ?? 'idle'} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <img key={src} className="widget-pet-image" src={src} alt="" draggable={false}
      onLoad={!sheet && custom ? ({ currentTarget }) => {
        const recognized = generatedCharacterSheet(currentTarget);
        if (recognized) setGenerated({ source: custom, sheet: recognized });
      } : undefined}
      onError={custom ? () => setFailedImage(custom) : undefined} />
  </span>;
}
