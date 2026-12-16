import type { Profile } from './section-profiles';

// Freeze the accepted 19E batch. Existing asphalt and junction nodes stay fixed.
export const streetScale20: Profile[] = [
  {
    "osmId": 388905986,
    "name": "松竹路二段67巷",
    "refs": [
      7923
    ],
    "start": [
      39657,
      -17876
    ],
    "end": [
      39494,
      -17518
    ],
    "before": [
      7,
      2.5
    ],
    "after": [
      7,
      4.12
    ],
    "shift": 1.49,
    "source": {
      "highway": "residential",
      "lanes": 1,
      "widthFrom": "default",
      "via": []
    }
  },
  {
    "osmId": 202795250,
    "name": "宜佳街",
    "refs": [
      48361
    ],
    "start": [
      53376,
      29202
    ],
    "end": [
      54174,
      29169
    ],
    "before": [
      10,
      0
    ],
    "after": [
      10,
      1.62
    ],
    "shift": -0.1,
    "source": {
      "highway": "service",
      "lanes": null,
      "widthFrom": "gov",
      "via": []
    }
  },
  {
    "osmId": 463664658,
    "name": "育才路",
    "refs": [
      49447
    ],
    "start": [
      61442,
      11014
    ],
    "end": [
      62038,
      11148
    ],
    "before": [
      6,
      1.5
    ],
    "after": [
      6,
      2.5
    ],
    "shift": -0.52,
    "source": {
      "highway": "residential",
      "lanes": null,
      "widthFrom": "gov",
      "via": []
    }
  },
  {
    "osmId": 240137739,
    "name": "五權西五街",
    "refs": [
      97144
    ],
    "start": [
      107,
      34839
    ],
    "end": [
      109,
      34224
    ],
    "before": [
      7,
      1.5
    ],
    "after": [
      7,
      3.12
    ],
    "shift": -0.67,
    "source": {
      "highway": "residential",
      "lanes": 1,
      "widthFrom": "gov",
      "via": []
    }
  }
];
