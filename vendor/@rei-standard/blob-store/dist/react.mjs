// src/react.js
import { useEffect, useState } from "react";
function useBlobUrl(store, value) {
  const [url, setUrl] = useState(store.isRef(value) ? void 0 : value ?? void 0);
  useEffect(() => {
    if (!store.isRef(value)) {
      setUrl(value ?? void 0);
      return;
    }
    let alive = true;
    setUrl(void 0);
    let objUrl;
    store.get(value).then((blob) => {
      if (!alive) return;
      if (blob) {
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      } else {
        setUrl(void 0);
      }
    }, () => {
      if (alive) setUrl(void 0);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [store, value]);
  return store.isRef(value) ? url : value ?? void 0;
}
export {
  useBlobUrl
};
