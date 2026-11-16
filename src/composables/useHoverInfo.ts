import { ref } from 'vue';
import type { CharacterEntity } from '../characters/types.js';
import type { FacePersonality } from '../characters/types.js';

export function useHoverInfo() {
    const visible = ref(false);
    const entity = ref<CharacterEntity | null>(null);
    const personality = ref<FacePersonality | null>(null);
    const x = ref(0);
    const y = ref(0);

    function show(
        nextEntity: CharacterEntity,
        nextPersonality: FacePersonality,
        clientX: number,
        clientY: number,
    ) {
        entity.value = nextEntity;
        personality.value = nextPersonality;
        x.value = clientX;
        y.value = clientY;
        visible.value = true;
    }

    function hide() {
        visible.value = false;
        entity.value = null;
        personality.value = null;
    }

    return {
        visible,
        entity,
        personality,
        x,
        y,
        show,
        hide,
    };
}
