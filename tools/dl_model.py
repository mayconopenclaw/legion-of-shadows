from huggingface_hub import snapshot_download
p=snapshot_download("cagliostrolab/animagine-xl-4.0", local_dir="/home/mayconpalmeira/Modelos/sd/animagine-xl-4.0",
  allow_patterns=["model_index.json","scheduler/*","text_encoder/*.json","text_encoder/*.safetensors","text_encoder_2/*.json","text_encoder_2/*.safetensors","tokenizer/*","tokenizer_2/*","unet/*","vae/*"],
  ignore_patterns=["*.bin","*.onnx","*.ckpt"])
print("DONE",p)
