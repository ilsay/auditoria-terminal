import { atenderApi } from "./api.js";

export default {
  fetch(request, env) {
    return atenderApi(request, env);
  }
};
