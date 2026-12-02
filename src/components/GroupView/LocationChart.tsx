import { useState, useEffect, useRef } from 'react';
import { checkIfAdmin } from '../../backend/events';
import { Location } from '../../types';

interface LocationChartProps {
  selectedLocation?: string;
  locationOptions: any;
  locationVotes: any;
  selectionMade: boolean;
}

/**
 *
 * Contains information on the vote count for each location.
 *
 * @param LocationChartProps
 * @returns Page Support Component - Admin
 */
export default function LocationChart({
  selectedLocation,
  locationOptions,
  locationVotes,
  selectionMade,
}: LocationChartProps) {
  const [isClicked, setIsClicked] = useState(selectedLocation !== '');
  const [showInput, setShowInput] = useState(false);
  const [building, setBuilding] = useState('');
  // Pointer type of the last press; click events don't report it in every browser.
  const lastPointerType = useRef('');

  const combined = locationOptions.map((loc: any, idx: any) => {
    return { location: loc, votes: locationVotes[idx] };
  });
  combined.sort((a: any, b: any) => b.votes - a.votes);
  locationOptions = combined.map((item: any) => item.location);
  locationVotes = combined.map((item: any) => item.votes);

  function handleRowClick(loc: string) {
    if (!checkIfAdmin() || selectionMade) {
      return;
    }

    setBuilding(loc);
    setShowInput(true);
    setIsClicked(true);
  }

  function getBookingLink(building: string): string {
    if (building === 'TSAI City') {
      return 'https://city.yale.edu/tsai-city-rooms';
    } else if (building === 'Bass') {
      return 'https://schedule.yale.edu/reserve/spaces/basslibrary';
    } else if (building === 'Sterling') {
      return 'https://schedule.yale.edu/spaces?lid=9060';
    } else if (building === '17 Hillhouse') {
      return 'https://schedule.yale.edu/spaces?lid=14618';
    } else {
      return 'https://25live.collegenet.com/pro/yale#!/home/event/form';
    }
  }

  useEffect(() => {
    function handleKeyPress(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setShowInput(false);
      }
    }
    window.addEventListener('keydown', handleKeyPress);
    return () => {
      window.removeEventListener('keydown', handleKeyPress);
    };
  }, []);

  return (
    <>
      {locationOptions && (
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2 border border-gray-200 dark:border-gray-700">
          <div className="space-y-1">
            {locationOptions?.map((loc: Location, idx: number) => (
              <div
                key={idx}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') handleRowClick(loc);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === 'mouse') setShowInput(false);
                }}
                onPointerDown={(e) => {
                  lastPointerType.current = e.pointerType;
                }}
                onClick={() => {
                  // Mouse clicks only open (hover handles closing); taps toggle.
                  if (lastPointerType.current === 'mouse') {
                    handleRowClick(loc);
                    return;
                  }
                  if (showInput && building === loc) {
                    setShowInput(false);
                  } else {
                    handleRowClick(loc);
                  }
                }}
                className={`flex items-center justify-between px-2 py-1.5 rounded text-sm cursor-pointer transition-colors ${
                  checkIfAdmin() && !selectionMade
                    ? 'hover:bg-gray-100 dark:hover:bg-gray-700'
                    : ''
                } ${
                  isClicked && selectedLocation?.includes(loc)
                    ? 'bg-primary/10 dark:bg-primary/20'
                    : ''
                }`}
              >
                <span
                  className="text-gray-700 dark:text-gray-300 break-words flex-1 min-w-0 pr-2"
                  style={{ wordBreak: 'break-word' }}
                >
                  {loc}
                </span>
                {showInput &&
                building === loc &&
                checkIfAdmin() &&
                !selectionMade ? (
                  <button
                    className="bg-primary text-white py-0.5 px-2 rounded text-xs font-medium hover:bg-blue-600 transition-colors flex-shrink-0"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.open(
                        getBookingLink(building),
                        '_blank',
                        'noopener,noreferrer'
                      );
                    }}
                  >
                    Book
                  </button>
                ) : (
                  <span className="text-gray-500 dark:text-gray-400 text-xs flex-shrink-0">
                    {locationVotes[idx]}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
