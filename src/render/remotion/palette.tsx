import { createContext, useContext } from "react";
import { SCENE_PALETTES, type BackdropPattern, type ScenePalette } from "../scene-colors.js";

/** 動画 1 本の色と背景の模様。場面の部品が、主色と補助を読む */
export interface SceneLook extends ScenePalette {
  pattern: BackdropPattern;
}

const DEFAULT_LOOK: SceneLook = {
  main: SCENE_PALETTES[0].main,
  sub: SCENE_PALETTES[0].sub,
  pattern: "dots",
};

const LookContext = createContext<SceneLook>(DEFAULT_LOOK);

export const LookProvider = LookContext.Provider;
export const useLook = (): SceneLook => useContext(LookContext);
