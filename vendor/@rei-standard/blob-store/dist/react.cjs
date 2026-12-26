"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/react.js
var react_exports = {};
__export(react_exports, {
  useBlobUrl: () => useBlobUrl
});
module.exports = __toCommonJS(react_exports);
var import_react = require("react");
function useBlobUrl(store, value) {
  const [url, setUrl] = (0, import_react.useState)(store.isRef(value) ? void 0 : value ?? void 0);
  (0, import_react.useEffect)(() => {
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
