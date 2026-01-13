#!/usr/bin/env python3
"""
Check available OpenAI models - shows the most modern models available
"""

import os
from dotenv import load_dotenv
load_dotenv(".env.local")

from openai import OpenAI

def main():
    OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
    
    if not OPENAI_API_KEY:
        print("❌ OPENAI_API_KEY not found in environment")
        print("💡 Make sure you have a .env.local file with OPENAI_API_KEY set")
        return
    
    print("🔍 Checking available OpenAI models...\n")
    
    try:
        client = OpenAI(api_key=OPENAI_API_KEY)
        
        # List available models
        models = client.models.list()
        
        # Categorize models
        chat_models = []
        embedding_models = []
        vision_models = []
        image_models = []
        audio_models = []
        other_models = []
        
        # Known modern model patterns
        modern_chat_models = [
            'gpt-4o', 'gpt-4-turbo', 'gpt-4', 'gpt-3.5-turbo', 
            'o1', 'o3', 'gpt-4.1', 'gpt-4.5'
        ]
        
        for model in models.data:
            model_id = model.id.lower()
            
            if any(pattern in model_id for pattern in modern_chat_models):
                chat_models.append(model.id)
            elif 'embedding' in model_id:
                embedding_models.append(model.id)
            elif 'vision' in model_id or 'gpt-4' in model_id:
                vision_models.append(model.id)
            elif 'dall-e' in model_id or 'image' in model_id:
                image_models.append(model.id)
            elif 'whisper' in model_id or 'audio' in model_id or 'tts' in model_id:
                audio_models.append(model.id)
            else:
                other_models.append(model.id)
        
        # Remove duplicates and sort
        chat_models = sorted(set(chat_models))
        embedding_models = sorted(set(embedding_models))
        vision_models = sorted(set(vision_models))
        image_models = sorted(set(image_models))
        audio_models = sorted(set(audio_models))
        
        # Print results with emphasis on modern models
        print("=" * 60)
        print("📊 AVAILABLE MODELS SUMMARY")
        print("=" * 60)
        
        print(f"\n🤖 CHAT/COMPLETION MODELS ({len(chat_models)}):")
        print("-" * 60)
        
        # Highlight the most modern models
        modern_priority = ['gpt-4o', 'o1', 'o3', 'gpt-4-turbo', 'gpt-4.1', 'gpt-4.5']
        priority_models = []
        regular_models = []
        
        for model in chat_models:
            model_lower = model.lower()
            if any(priority in model_lower for priority in modern_priority):
                priority_models.append(model)
            else:
                regular_models.append(model)
        
        for model in sorted(priority_models, key=lambda x: (x.startswith('o1') or x.startswith('o3'), x.startswith('gpt-4o'), x)):
            print(f"  ⭐ {model} (MODERN)")
        
        for model in sorted(regular_models):
            print(f"  • {model}")
        
        if embedding_models:
            print(f"\n🧠 EMBEDDING MODELS ({len(embedding_models)}):")
            print("-" * 60)
            for model in embedding_models:
                modern = '⭐' if '3' in model else '•'
                print(f"  {modern} {model}")
        
        if image_models:
            print(f"\n🎨 IMAGE GENERATION MODELS ({len(image_models)}):")
            print("-" * 60)
            for model in image_models:
                print(f"  • {model}")
        
        if audio_models:
            print(f"\n🎵 AUDIO MODELS ({len(audio_models)}):")
            print("-" * 60)
            for model in audio_models:
                print(f"  • {model}")
        
        # Test some modern models
        print("\n" + "=" * 60)
        print("🧪 TESTING MODERN MODELS")
        print("=" * 60)
        
        # Test GPT-4o (most modern general model)
        test_models = [
            ('gpt-4o', 'GPT-4o (Latest multimodal)'),
            ('gpt-4o-mini', 'GPT-4o-mini (Fast, cost-effective)'),
            ('gpt-4-turbo', 'GPT-4 Turbo'),
            ('o1-preview', 'O1 Preview (Reasoning model)'),
            ('o1-mini', 'O1 Mini (Reasoning model)'),
            ('gpt-4', 'GPT-4'),
            ('gpt-3.5-turbo', 'GPT-3.5 Turbo')
        ]
        
        working_models = []
        for model_id, description in test_models:
            try:
                response = client.chat.completions.create(
                    model=model_id,
                    messages=[{"role": "user", "content": "Say 'OK'"}],
                    max_tokens=10
                )
                status = "✅"
                working_models.append(model_id)
            except Exception as e:
                error_msg = str(e)
                if 'model_not_found' in error_msg or 'not found' in error_msg.lower():
                    status = "❌ Not available"
                elif 'rate_limit' in error_msg.lower():
                    status = "⚠️  Rate limited (but available)"
                    working_models.append(model_id)
                else:
                    status = f"⚠️  Error: {error_msg[:50]}"
            
            print(f"\n{description}:")
            print(f"  {status}")
        
        # Test embedding model
        print(f"\n🧠 Testing text-embedding-3-large...")
        try:
            embedding_response = client.embeddings.create(
                model="text-embedding-3-large",
                input="Test embedding"
            )
            print(f"  ✅ Available - {len(embedding_response.data[0].embedding)} dimensions")
            working_models.append("text-embedding-3-large")
        except Exception as e:
            if 'not found' in str(e).lower():
                print(f"  ❌ Not available")
            else:
                print(f"  ⚠️  Error: {str(e)[:50]}")
        
        # Summary
        print("\n" + "=" * 60)
        print("📋 SUMMARY")
        print("=" * 60)
        print(f"✅ Working models: {len(working_models)}")
        if working_models:
            print(f"\nRecommended models for your use case:")
            if any('gpt-4o' in m for m in working_models):
                print("  • GPT-4o or GPT-4o-mini - Best for general use")
            if any('o1' in m for m in working_models):
                print("  • O1 models - Best for complex reasoning")
            print("  • text-embedding-3-large - Best for embeddings")
        
    except Exception as e:
        print(f"❌ Error checking models: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    main()
