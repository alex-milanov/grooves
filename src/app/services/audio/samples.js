let cache =
  typeof module !== 'undefined' && module.hot?.data?.cache instanceof Map
    ? module.hot.data.cache
    : new Map();

export const get = (key) => cache.get(key);
export const set = (key, buffer) => cache.set(key, buffer);

export const key = (kit, sample) => `${kit}/${sample}`;

if (typeof module !== 'undefined' && module.hot) {
  module.hot.dispose((data) => {
    data.cache = cache;
  });
}
