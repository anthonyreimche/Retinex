import { describe, expect, it } from "vitest";
import manifest from "../safelight.json";
import pkg from "../package.json";
import { PANEL_ID, activate, deactivate } from "../src/index";
import { DEFAULT_PARAMS } from "../src/model";
import { EXT_ID, STAGE_ID, qualified } from "../src/params";
import { fakeApi } from "./support/fake-api";

describe("activate", () => {
  it("registers the stage and the panel", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.stages.map((s) => s.id)).toEqual([STAGE_ID]);
    expect(rig.panels.map((p) => p.id)).toEqual([PANEL_ID]);
    deactivate();
  });

  it("declares the panel's switch on the effect's own param, which needs no patch: the stage derives the rest", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.panels[0].switch).toEqual({ param: qualified("on") });
    deactivate();
  });

  it("names its contributions under the manifest's id and versions both files alike", () => {
    expect(EXT_ID).toBe(manifest.id);
    expect(PANEL_ID.startsWith(`${manifest.id}.`)).toBe(true);
    expect(STAGE_ID.startsWith(`${manifest.id}.`)).toBe(true);
    expect(pkg.version).toBe(manifest.version);
    expect(manifest.minAppVersion).toBe("3.2.10");
  });

  it("names no other program in what users read", () => {
    const text = [manifest.name, manifest.description, ...manifest.keywords].join(" ");
    expect(text).not.toMatch(/rawtherapee|darktable|lightroom|photoshop/i);
  });

  it("never writes a derived value into the bag, whatever changes it", () => {
    const rig = fakeApi();
    activate(rig.api);
    rig.replace({ [qualified("on")]: true, [qualified("radius")]: 20 });
    rig.replace({ ...rig.params(), [qualified("strength")]: 30 });
    expect(Object.keys(rig.params()).sort()).toEqual([qualified("on"), qualified("radius"), qualified("strength")].sort());
    deactivate();
  });

  it("resets the photo in one undo step", () => {
    const rig = fakeApi({ [qualified("on")]: true, [qualified("strength")]: 70 });
    activate(rig.api);
    rig.panels[0].onReset?.();
    expect(rig.params()[qualified("on")]).toBe(false);
    expect(rig.params()[qualified("strength")]).toBe(DEFAULT_PARAMS.strength);
    expect(rig.commits).toEqual(["Retinex reset"]);
    deactivate();
  });
});
