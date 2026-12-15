import { Component } from '@angular/core';

const TOTAL = 100;

interface Flake {
  /** Start position from the left edge, vw. */
  x: number;
  /** Horizontal sway distance, vw. */
  drift: number;
  /** Icon size, px. */
  size: number;
  opacity: number;
  /** Time for one fall from top to bottom, s. */
  fall: number;
  /** Time for one sway, s. */
  sway: number;
  /** Negative start delay, s: the flake starts in the middle of its fall. */
  delay: number;
  alternate: boolean;
}

const random = (min: number, max: number) => min + Math.random() * (max - min);

function createFlake(): Flake {
  const fall = random(10, 30);
  return {
    x: random(0, 100),
    drift: random(-10, 10),
    size: random(6, 24),
    opacity: random(0.2, 1),
    fall,
    sway: random(2, 6),
    delay: -random(0, fall),
    alternate: Math.random() > 0.5,
  };
}

@Component({
  selector: 'app-snow',
  templateUrl: './snow.component.html',
  styleUrl: './snow.component.scss',
  host: {
    'aria-hidden': 'true',
    '[class.heart]': 'ocasion === "heart"',
    '[class.snow]': 'ocasion === "snow"',
  },
})
export class SnowComponent {
  protected isFeb14 = new Date().getMonth() === 1 && new Date().getDate() === 14;
  protected enabled = [0, 1, 11].includes(new Date().getMonth());

  ocasion: 'heart' | 'snow' = this.isFeb14 ? 'heart' : 'snow';

  protected readonly icons = {
    snow: { regular: 'snowflake', alternate: 'mode_cool' },
    heart: { regular: 'favorite', alternate: 'favorite_border' },
  };

  /** New random values on each launch. The CSS animation loops each flake from the top again. */
  protected readonly flakes: Flake[] = this.enabled ? Array.from({ length: TOTAL }, createFlake) : [];
}
