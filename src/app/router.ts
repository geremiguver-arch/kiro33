/**
 * Hash router (no dependency): #/ , #/estimates, #/tools, #/project/<id>,
 * #/project/<id>/room/<id>, #/project/<id>/room/<id>/result,
 * #/project/<id>/purchases, #/prices, #/settings, #/trash.
 */

import { useEffect, useState } from "react";

export type Route =
  | { name: "home" }
  | { name: "estimates" }
  | { name: "tools" }
  | { name: "project"; projectId: string }
  | { name: "room"; projectId: string; roomId: string }
  | { name: "result"; projectId: string; roomId: string }
  | { name: "pdf"; projectId: string }
  | { name: "purchases"; projectId: string }
  | { name: "prices" }
  | { name: "settings" }
  | { name: "trash" }
  | { name: "install" }
  | { name: "about" }
  | { name: "unknown" };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "").replace(/\/+$/, "");
  const parts = path.split("/").filter((p) => p !== "");
  if (parts.length === 0) return { name: "home" };
  if (parts[0] === "estimates") return { name: "estimates" };
  if (parts[0] === "tools") return { name: "tools" };
  if (parts[0] === "prices") return { name: "prices" };
  if (parts[0] === "settings") return { name: "settings" };
  if (parts[0] === "trash") return { name: "trash" };
  if (parts[0] === "install") return { name: "install" };
  if (parts[0] === "about") return { name: "about" };
  if (parts[0] === "project" && parts[1] !== undefined) {
    if (parts[2] === "pdf") return { name: "pdf", projectId: parts[1] };
    if (parts[2] === "purchases") return { name: "purchases", projectId: parts[1] };
    if (parts[2] === "room" && parts[3] !== undefined) {
      if (parts[4] === "result") return { name: "result", projectId: parts[1], roomId: parts[3] };
      return { name: "room", projectId: parts[1], roomId: parts[3] };
    }
    return { name: "project", projectId: parts[1] };
  }
  return { name: "unknown" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = (): void => setRoute(parseRoute(location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
