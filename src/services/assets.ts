export const SCENE_IMAGES = {
  manor_night: '/src/assets/images/pixel_manor_night_1798206995587.jpg',
  morning_fog: '/src/assets/images/pixel_morning_fog_1798206995340.jpg',
  voting_hall: '/src/assets/images/pixel_voting_hall_1798206995367.jpg',
  paused_hour: '/src/assets/images/pixel_paused_hour_1798206993819.jpg',
  game_over: '/src/assets/images/pixel_game_over_1798206998148.jpg',
  card_back: '/src/assets/images/pixel_card_back_1798206995574.jpg',
} as const;

export type SceneImageKey = keyof typeof SCENE_IMAGES;
