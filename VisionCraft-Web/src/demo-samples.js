import scooter from './assets/demo-samples/mint-scooter.webp';
import bottle from './assets/demo-samples/blue-bottle.webp';
import backpack from './assets/demo-samples/coral-backpack.webp';
import camera from './assets/demo-samples/vintage-camera.webp';

export const demoSamples = [
  { label: '薄荷机车', name: 'mint-scooter.webp', mode: 'replace', target: '摩托车', scene: 'coast', src: scooter },
  { label: '窗边蓝瓶', name: 'blue-bottle.webp', mode: 'remove', target: '瓶子', scene: 'forest', src: bottle },
  { label: '珊瑚背包', name: 'coral-backpack.webp', mode: 'extract', target: '背包', scene: 'forest', src: backpack },
  { label: '复古相机', name: 'vintage-camera.webp', mode: 'extract', target: 'camera', scene: 'studio', src: camera },
];
