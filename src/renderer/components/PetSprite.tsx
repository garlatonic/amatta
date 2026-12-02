import { useState } from 'react';
import type { PetPose } from '../types';
import defaultSheet from '../assets/fox-states.png?no-inline';
import { generatedCharacterSheet } from './character-image';
import './Widget.css';

export default function PetSprite({ image, pose = 'idle', label }: {
  image: string | null;
  pose?: PetPose;
  label?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [generated, setGenerated] = useState<{ source: string; sheet: string } | null>(null);
  const custom = image !== failedImage ? image : null;
  const sheet = custom ? (generated?.source === custom ? generated.sheet : null) : defaultSheet;
  const src = sheet ?? custom ?? defaultSheet;
  const legacyPose = { idle: 'idle', working: 'working', approval: 'request', input: 'request',
    sulking: 'request', sleepy: 'working', stop: 'stop', error: 'idle' }[pose];
  return <span className="widget-pet-sprite" data-frames={custom ? sheet ? 'sheet' : 'still' : 'fox'}
    data-pose={custom ? legacyPose : pose} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <img key={src} className="widget-pet-image" src={src} alt="" draggable={false}
      onLoad={!sheet && custom ? ({ currentTarget }) => {
        const recognized = generatedCharacterSheet(currentTarget);
        if (recognized) setGenerated({ source: custom, sheet: recognized });
      } : undefined}
      onError={custom ? () => setFailedImage(custom) : undefined} />
  </span>;
}
