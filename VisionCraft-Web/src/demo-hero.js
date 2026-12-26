import { demoSamples } from './demo-samples.js';
import forest from './assets/demo-scenes/forest.webp';
import mountain from './assets/demo-scenes/mountain.webp';
import coast from './assets/demo-scenes/coast.webp';
import studio from './assets/demo-scenes/studio.webp';
import hills from './assets/morph-scenes/hills.jpg';
import lake from './assets/morph-scenes/lake.jpg';
import wildflowers from './assets/morph-scenes/wildflowers.jpg';
import mountains from './assets/morph-scenes/forest.jpg';

// Keep the reference component's semicircle, with locally bundled images.
export function renderHero(gallery) {
  const images = [
    { src: demoSamples[3].src, alt: '复古相机示例原图' },
    { src: forest, alt: '林间空地背景素材' },
    { src: lake, alt: '湖面倒影背景素材' },
    { src: demoSamples[0].src, alt: '薄荷机车示例原图' },
    { src: coast, alt: '海岸日落背景素材' },
    { src: hills, alt: '青翠山丘背景素材' },
    { src: demoSamples[2].src, alt: '珊瑚背包示例原图' },
    { src: studio, alt: '摄影棚背景素材' },
    { src: wildflowers, alt: '野花背景素材' },
    { src: demoSamples[1].src, alt: '窗边蓝瓶示例原图' },
    { src: mountains, alt: '远山背景素材' },
    { src: mountain, alt: '雪山公路背景素材' },
  ];
  gallery.innerHTML = images.map((image, index) => {
    const angle = 20 + 140 * index / (images.length - 1);
    const radians = angle * Math.PI / 180;
    return `<div class="arc-position" style="--arc-x:${Math.cos(radians)};--arc-y:${Math.sin(radians)};--rotation:${angle / 4}deg;--delay:${index * 100}ms;z-index:${images.length - index}">
      <div class="arc-reveal"><div class="arc-tile"><img src="${image.src}" alt="${image.alt}" width="120" height="120" draggable="false" /></div></div>
    </div>`;
  }).join('');
  gallery.querySelectorAll('img').forEach(image => {
    image.addEventListener('error', () => { image.src = studio; }, { once: true });
  });
}
