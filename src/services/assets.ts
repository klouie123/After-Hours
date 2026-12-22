export const SCENE_IMAGES = {
  manor_night: '/src/assets/images/hero_manor_night_1797972755619.jpg',
  morning_fog: '/src/assets/images/scene_morning_fog_1797972756798.jpg',
  voting_hall: '/src/assets/images/scene_voting_hall_1797972754188.jpg',
  paused_hour: '/src/assets/images/scene_paused_hour_1797972757250.jpg',
  game_over: '/src/assets/images/scene_game_over_1797972757946.jpg',
  card_back: '/src/assets/images/card_back_emblem_1797972756488.jpg',
} as const;

export type SceneImageKey = keyof typeof SCENE_IMAGES;
