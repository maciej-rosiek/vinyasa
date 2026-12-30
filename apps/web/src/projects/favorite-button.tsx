import { Star } from 'lucide-react';
import { useQuery } from '../replica/index.ts';
import { useActions } from '../tasks/actions.ts';
import { IconButton } from '../ui/button.tsx';

export function FavoriteButton({ projectId, className = '' }: { projectId: string; className?: string }) {
  const actions = useActions();
  const isFavorite = useQuery(['favorite'], (store) => store.all('favorite').some((favorite) => favorite.projectId === projectId), [
    projectId,
  ]);
  return (
    <IconButton
      label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
      className={isFavorite ? '' : className}
      onClick={(event) => {
        event.stopPropagation();
        actions.toggleFavorite(projectId);
      }}
    >
      <Star size={14} className={isFavorite ? 'fill-[#d9a22b] text-[#d9a22b]' : ''} />
    </IconButton>
  );
}
