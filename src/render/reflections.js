import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Faint reflections of a plain lit room on everything in the scene, so metal, glass and polished
// floors catch some light in the shade. They fade with the daylight. Low goes without.
const STRENGTH = 0.1;
const NIGHT = 0.05;   // of the daytime strength

export function createReflections(renderer, scene, env) {
  let map = null;
  const fade = () => { scene.environmentIntensity = STRENGTH * (NIGHT + (1 - NIGHT) * env.daylight); };
  env.listeners.add(fade);
  fade();
  return {
    setQuality(q) {
      // The checks' scene engine has a renderer that draws nothing, and so nothing to make the map with.
      if (q !== 'low' && !map && renderer.getClearColor) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        map = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      }
      scene.environment = q === 'low' ? null : map;
    },
  };
}
