#!/usr/bin/env python3
"""Generate dark-fantasy character sprites with local SDXL (Animagine XL 4.0)."""
import argparse, pathlib, time, torch
from diffusers import StableDiffusionXLPipeline, EulerAncestralDiscreteScheduler

ROOT = pathlib.Path(__file__).parent.parent
MODEL = "/home/mayconpalmeira/Modelos/sd/animagine-xl-4.0"
RAW = ROOT / "assets" / "raw"

NEG = ("lowres, bad anatomy, bad hands, text, error, missing finger, extra digits, fewer digits, cropped, "
       "worst quality, low quality, low score, bad score, average score, signature, watermark, username, blurry, "
       "multiple views, multiple girls, extra limbs, gun, modern clothing, photo")

STYLE = "masterpiece, best quality, very aesthetic, absurdres, dark fantasy, dramatic lighting, full body, solo"

PROMPTS = {
  "soldier": ("1boy, full body, standing, legs, boots, black plate armor, glowing red eyes, horned helmet, tattered dark cloak, "
              "jagged dark sword, menacing, evil warrior, purple energy accents, simple background, solid green background"),
  "archer":  ("1boy, full body, standing, legs, boots, hooded cloak, archer, glowing cyan eyes, dark leather armor, holding bow, "
              "drawing bow, glowing blue energy arrow, purple runes, aiming sideways, simple background, solid green background"),
  "heavy":   ("1boy, full body, standing, legs, giant brute, muscular, dark rock armor, huge horns, glowing red eyes, lava cracks on body, "
              "huge double-headed battle axe, tattered cape, sharp teeth, monster, simple background, solid green background"),
  "elite":   ("1boy, full body, standing, legs, boots, dark knight, spiked black armor, glowing red eyes, crimson plume, red cape, "
              "giant greatsword with glowing red runes, wide stance, simple background, solid green background"),
  "weapon":  ("first-person view, gloved hand holding gothic revolver, ornate dark steel revolver, glowing cyan runes engraved on barrel, "
              "armored gauntlet, close-up, weapon focus, dark fantasy, no humans, simple background, solid green background"),
  "fpsgun":  ("first-person view, foreshortened, one hand holding handgun, armored gauntlet, dark gothic revolver, "
              "glowing cyan runes on the gun, aiming forward, arm from bottom right, dark fantasy, game screenshot, "
              "simple background, solid green background"),
  "boss":    ("1boy, full body, huge, colossal demon lord, gigantic, massive horns, glowing red eyes, abyssal black armor, "
              "dark purple and crimson aura, enormous claws, magma cracks, shadowy flames, towering monster, "
              "simple background, solid green background"),
}

def load():
    pipe = StableDiffusionXLPipeline.from_pretrained(MODEL, torch_dtype=torch.float16, variant=None, use_safetensors=True)
    pipe.scheduler = EulerAncestralDiscreteScheduler.from_config(pipe.scheduler.config)
    try:
        pipe.vae.enable_tiling()
        pipe.vae.enable_slicing()
    except Exception as e:
        print('vae opts', e)
    try:
        pipe.enable_xformers_memory_efficient_attention()
        print("xformers on")
    except Exception as e:
        print("xformers off:", e)
    try:
        pipe.enable_attention_slicing()
    except Exception as e:
        print('attn slicing', e)
    pipe.enable_model_cpu_offload()
    print("cpu offload on")
    return pipe

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--names", default="all")
    ap.add_argument("--seeds", default="11,23,42")
    ap.add_argument("--steps", type=int, default=28)
    ap.add_argument("--cfg", type=float, default=5.5)
    ap.add_argument("--w", type=int, default=768)
    ap.add_argument("--h", type=int, default=1152)
    ap.add_argument("--tag", default="")
    a = ap.parse_args()
    names = list(PROMPTS) if a.names == "all" else a.names.split(",")
    seeds = [int(s) for s in a.seeds.split(",")]
    RAW.mkdir(parents=True, exist_ok=True)
    pipe = load()
    for name in names:
        prompt = PROMPTS[name] + ", " + STYLE
        for seed in seeds:
            g = torch.Generator(device="cuda").manual_seed(seed)
            t0 = time.time()
            img = pipe(prompt=prompt, negative_prompt=NEG, width=a.w, height=a.h,
                       num_inference_steps=a.steps, guidance_scale=a.cfg, generator=g).images[0]
            out = RAW / f"{name}{a.tag}_{seed}.png"
            img.save(out)
            print(f"{out.name} {time.time()-t0:.1f}s", flush=True)

if __name__ == "__main__":
    main()
