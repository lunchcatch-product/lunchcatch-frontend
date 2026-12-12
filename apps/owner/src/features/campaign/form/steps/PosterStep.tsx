import {
  type ChangeEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useState,
} from 'react';
import { Button } from '@repo/ui';
import { Info, Plus, RotateCw, TriangleAlert, X } from 'lucide-react';

import type { CouponStepValues } from '@owner/api/campaign';
import {
  type ImageValue,
  isImageOfFile,
  uploadImage,
} from '@owner/api/imageUpload';
import {
  type CampaignPoster,
  countPosterTextLength,
  getCampaignPoster,
  getPosterGeneration,
  getPosterGenerationFailureMessage,
  isPosterGenerationDone,
  joinDiscountText,
  POSTER_GENERATION_POLL_INTERVAL_MS,
  POSTER_PHOTO_RULES,
  POSTER_PROMPT_MAX_LENGTH,
  POSTER_TEXT_RULES,
  type PosterSlotValues,
  type PosterTextValues,
  preparePosterImageUpload,
  requestPosterGeneration,
  toPosterTextInput,
  toPosterTextValues,
} from '@owner/api/poster';
import { getMyStore, type MyStore, type StoreMenu } from '@owner/api/store';
import { FilePreviewImage } from '@owner/ui/FilePreviewImage/FilePreviewImage';
import { ACCEPTED_IMAGE_TYPES, getImageFileError } from '@owner/ui/imageFile';
import { SkeletonBlock } from '@owner/ui/SkeletonBlock/SkeletonBlock';
import { StatusMessage } from '@owner/ui/StatusMessage/StatusMessage';

import { PosterPreview } from '../../PosterPreview';
import {
  clearPendingPosterGeneration,
  readPendingPosterGeneration,
  savePendingPosterGeneration,
  subscribePendingPosterGeneration,
} from '../posterGenerationStorage';
import { PosterTextFields } from '../PosterTextFields';
import { useCampaignForm } from '../useCampaignForm';

// 할인 기본 문구는 서버가 포스터를 만들 때 채우는 형식을 따른다 (예: 전체 메뉴 1000원 할인).
// 포스터를 만든 뒤 쿠폰 조건이 바뀌었는지 견줄 때 쓴다
const toPosterDiscountText = (
  { discountTarget, discountType, discountValue, menuId }: CouponStepValues,
  menus: StoreMenu[],
) => {
  if (discountValue === null) {
    return '';
  }

  const target =
    discountTarget === 'MENU'
      ? (menus.find(({ id }) => id === menuId)?.name ?? '')
      : '전체 메뉴';

  return `${target} ${discountValue}${discountType === 'PERCENT' ? '%' : '원'} 할인`.trim();
};

// 시간 칸은 집행 기간이 아니라 1단계에서 정한 쿠폰 사용 시간이다 (lc-backend #763)
const toPosterPeriod = ({
  usableFrom,
  usableUntil,
}: Pick<CouponStepValues, 'usableFrom' | 'usableUntil'>) =>
  `매일 ${usableFrom} ~ ${usableUntil}`;

// 불러오는 중이면 undefined, 실패하면 null
type Loadable<T> = T | null | undefined;

type PhotoRole = 'food' | 'venue';

// 포스터 생성에 쓸 사진 한 장. 고르자마자 올리고, 다 올리면 업로드 키를 생성 요청에 보낸다
interface PosterPhoto {
  id: string;
  role: PhotoRole;
  image: Extract<ImageValue, { file: File }>;
}

// 생성 요청의 진행 상태. 만드는 동안에는 생성 요청 ID로 상태를 다시 조회한다
type GenerationState =
  | { status: 'idle' }
  | { status: 'requesting' }
  | { status: 'running'; generationId: string }
  | { status: 'failed'; message: string };

interface FieldGroupProps {
  legend: string;
  description?: string;
  children: ReactNode;
}

const FieldGroup = ({ children, description, legend }: FieldGroupProps) => (
  <fieldset className="flex min-w-0 flex-col gap-3">
    <legend className="mb-3 text-body-mobile font-bold text-text-primary">
      {legend}
    </legend>
    {children}
    {description && (
      <p className="-mt-1 text-caption-mobile break-keep text-text-secondary">
        {description}
      </p>
    )}
  </fieldset>
);

interface PhotoPickerProps {
  label: string;
  photos: PosterPhoto[];
  // 이 묶음에 올릴 수 있는 장 수. 다 차면 추가 칸을 숨긴다
  maxCount: number;
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
  onRetry: (photo: PosterPhoto) => void;
}

// 사진을 여러 장 골라 바로 올린다. 올리는 중이면 진행률을, 실패하면 다시 시도를 사진 위에 보여준다
const PhotoPicker = ({
  disabled,
  label,
  maxCount,
  onAdd,
  onRemove,
  onRetry,
  photos,
}: PhotoPickerProps) => {
  const errorId = useId();
  const [fileError, setFileError] = useState<string>();
  const remaining = maxCount - photos.length;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // 같은 사진을 다시 골라도 change가 일어나도록 비운다
    event.target.value = '';

    const error = files.map(getImageFileError).find(Boolean);
    const accepted = files
      .filter((file) => !getImageFileError(file))
      .slice(0, remaining);

    setFileError(
      error ??
        (files.length > remaining
          ? `${label}은 ${maxCount}장까지 올릴 수 있어요`
          : undefined),
    );

    if (accepted.length > 0) {
      onAdd(accepted);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-wrap gap-2">
        {photos.map((photo) => (
          <li className="relative size-24" key={photo.id}>
            <FilePreviewImage
              className="size-24 rounded-lg border border-border-subtle object-cover"
              file={photo.image.file}
            />
            {photo.image.status === 'uploading' && (
              <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-bg-inverse/50 text-caption-mobile font-semibold text-text-on-inverse">
                {Math.round(photo.image.progress)}%
              </span>
            )}
            {photo.image.status === 'failed' && (
              <button
                aria-label={`${label} 다시 올리기`}
                className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-bg-inverse/60 text-caption-mobile font-semibold text-text-on-inverse"
                onClick={() => onRetry(photo)}
                type="button"
              >
                <RotateCw aria-hidden="true" className="size-4" />
                다시 시도
              </button>
            )}
            <button
              aria-label={`${label} 빼기`}
              className="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full bg-bg-inverse/85 text-text-on-inverse disabled:opacity-40"
              disabled={disabled}
              onClick={() => onRemove(photo.id)}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </li>
        ))}
        {remaining > 0 && (
          <li>
            <label className="flex size-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border-subtle text-caption-mobile text-text-secondary has-disabled:cursor-not-allowed has-disabled:opacity-40 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action-primary">
              <input
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                aria-describedby={fileError ? errorId : undefined}
                aria-label={`${label} 추가`}
                className="sr-only"
                disabled={disabled}
                multiple
                onChange={handleChange}
                type="file"
              />
              <Plus aria-hidden="true" className="size-5" />
              추가
            </label>
          </li>
        )}
      </ul>
      {fileError && (
        <p
          className="ml-1 text-caption-mobile break-keep text-status-danger-fg"
          id={errorId}
          role="alert"
        >
          {fileError}
        </p>
      )}
    </div>
  );
};

interface PromptFieldProps {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

// 원하는 분위기나 색. 선택이고 100자까지다. 가게명, 할인, 시간은 서버가 넣으므로 적지 않는다
const PromptField = ({ disabled, onChange, value }: PromptFieldProps) => {
  const countId = useId();

  return (
    <div className="flex flex-col gap-2">
      <textarea
        aria-describedby={countId}
        aria-label="원하는 분위기"
        className="min-h-20 w-full resize-none rounded-md border border-border-subtle bg-bg-surface px-3 py-2.5 text-caption-web text-text-primary placeholder:text-text-secondary focus:border-action-primary focus:outline-none disabled:opacity-60"
        disabled={disabled}
        onChange={(event) =>
          onChange(
            [...event.target.value].slice(0, POSTER_PROMPT_MAX_LENGTH).join(''),
          )
        }
        placeholder="예) 따뜻한 가을 느낌, 주황색 위주"
        rows={3}
        value={value}
      />
      <p
        className="-mt-1 mr-1 text-right text-caption-mobile text-text-secondary"
        id={countId}
      >
        {countPosterTextLength(value)}/{POSTER_PROMPT_MAX_LENGTH}
      </p>
    </div>
  );
};

// 등록 2단계: 음식 사진과 매장 사진, 원하는 분위기를 보내면 서버가 포스터 이미지를 만들고 가게명, 할인, 시간 글자를 얹는다.
// 만드는 데 1분 안팎 걸리고 화면을 떠나도 서버가 계속 만든다. 만든 뒤 가게명과 할인 문구를 고치면 미리보기에 바로 보이고
// "다음"에서 저장한다. 다시 만들면 이미지만 바뀌고 고친 문구는 남는다
export const PosterStep = () => {
  const { campaignId, setPoster, values } = useCampaignForm();
  const { coupon, poster } = values;
  const [store, setStore] = useState<Loadable<MyStore>>();
  // 값이 바뀌면 가게 정보를 다시 불러온다
  const [storeRequestId, setStoreRequestId] = useState(0);
  const [photos, setPhotos] = useState<PosterPhoto[]>([]);
  const [prompt, setPrompt] = useState('');
  // 다른 단계에 다녀오거나 새로고침해도 만들고 있던 요청을 이어서 조회한다
  const [generation, setGeneration] = useState<GenerationState>(() => {
    const generationId = readPendingPosterGeneration(campaignId);

    return generationId
      ? { status: 'running', generationId }
      : { status: 'idle' };
  });

  useEffect(() => {
    let ignore = false;

    getMyStore().then((result) => {
      if (!ignore) {
        setStore(result.ok ? result.data : null);
      }
    });

    // 응답 전에 화면을 벗어나면 결과를 버린다
    return () => {
      ignore = true;
    };
  }, [storeRequestId]);

  // 다른 단계에 다녀오는 사이 앞 화면이 보낸 요청의 응답이 오면 이 화면이 이어서 조회한다.
  // 이 화면이 보낸 요청이면 요청 함수가 바로 뒤에 같은 값으로 다시 바꾼다
  useEffect(
    () =>
      subscribePendingPosterGeneration(campaignId, (generationId) =>
        setGeneration((prev) =>
          prev.status === 'idle' || prev.status === 'requesting'
            ? { status: 'running', generationId }
            : prev,
        ),
      ),
    [campaignId],
  );

  const runningGenerationId =
    generation.status === 'running' ? generation.generationId : null;

  // 폼의 setPoster는 그릴 때마다 새로 만들어져, 조회 effect가 그때마다 다시 돌지 않게 effect 이벤트로 감싼다
  const applyCreatedPoster = useEffectEvent((created: CampaignPoster) =>
    // 아직 저장하지 않은 고친 문구가 있으면 남긴다. 저장한 문구는 서버가 새 포스터에 이어 준다
    setPoster((prev) => ({ ...created, text: prev?.text ?? created.text })),
  );

  // 만드는 동안 상태를 다시 조회한다. 끝나면 저장된 포스터를 불러온다.
  // 조회가 일시적으로 실패하면 다음 간격에 다시 조회하고, 그 요청이 없으면(POSTER-031) 기다리기를 그만둔다
  useEffect(() => {
    if (!runningGenerationId) {
      return;
    }

    let ignore = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (next: GenerationState) => {
      clearPendingPosterGeneration(campaignId);
      setGeneration(next);
    };

    const poll = async () => {
      const result = await getPosterGeneration(campaignId, runningGenerationId);

      if (ignore) {
        return;
      }

      if (!result.ok) {
        if (result.code === 'POSTER-031') {
          finish({ status: 'idle' });
          return;
        }

        timer = setTimeout(poll, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      if (!isPosterGenerationDone(result.data)) {
        timer = setTimeout(poll, POSTER_GENERATION_POLL_INTERVAL_MS);
        return;
      }

      if (result.data.status === 'FAILED') {
        finish({
          status: 'failed',
          message: getPosterGenerationFailureMessage(result.data.errorCode),
        });
        return;
      }

      const saved = await getCampaignPoster(campaignId);

      if (ignore) {
        return;
      }

      if (!saved.ok || !saved.data) {
        finish({
          status: 'failed',
          message: '포스터는 만들었지만 불러오지 못했어요. 새로고침해 주세요.',
        });
        return;
      }

      applyCreatedPoster(saved.data.poster);
      finish({ status: 'idle' });
    };

    void poll();

    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [campaignId, runningGenerationId]);

  if (store === undefined) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3 px-page">
        <span className="sr-only">포스터를 만들 정보를 불러오는 중</span>
        {[120, 120, 420].map((height, index) => (
          <SkeletonBlock height={height} key={index} />
        ))}
      </div>
    );
  }

  if (store === null) {
    return (
      <StatusMessage
        description="잠시 후 다시 시도해 주세요."
        onRetry={() => {
          setStore(undefined);
          setStoreRequestId((id) => id + 1);
        }}
        title="포스터를 만들 정보를 불러오지 못했어요"
      />
    );
  }

  const isGenerating =
    generation.status === 'requesting' || generation.status === 'running';
  const foodPhotos = photos.filter(({ role }) => role === 'food');
  const venuePhotos = photos.filter(({ role }) => role === 'venue');
  const isUploading = photos.some(
    ({ image }) => image.status === 'selected' || image.status === 'uploading',
  );
  const keysOf = (list: PosterPhoto[]) =>
    list.flatMap(({ image }) =>
      image.status === 'attached' ? [image.uploadKey] : [],
    );
  const foodKeys = keysOf(foodPhotos);
  const venueKeys = keysOf(venuePhotos);
  const canGenerate =
    !isGenerating &&
    !isUploading &&
    foodKeys.length >= POSTER_PHOTO_RULES.minFoodCount &&
    venueKeys.length >= POSTER_PHOTO_RULES.minVenueCount &&
    foodKeys.length + venueKeys.length === photos.length;

  const updatePhotoImage = (
    id: string,
    file: File,
    image: PosterPhoto['image'],
  ) =>
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === id && isImageOfFile(photo.image, file)
          ? { ...photo, image }
          : photo,
      ),
    );

  const uploadPhoto = async ({ id, image }: PosterPhoto) => {
    const { file } = image;
    const target =
      image.status === 'failed'
        ? image
        : ({ status: 'selected', file } as const);

    updatePhotoImage(id, file, { status: 'uploading', file, progress: 0 });

    const uploaded = await uploadImage(target, {
      prepare: (request) => preparePosterImageUpload(campaignId, request),
      onProgress: (progress) =>
        updatePhotoImage(id, file, { status: 'uploading', file, progress }),
    });

    updatePhotoImage(id, file, uploaded);
  };

  const addPhotos = (role: PhotoRole, files: File[]) => {
    const added = files.map((file): PosterPhoto => ({
      id: crypto.randomUUID(),
      role,
      image: { status: 'selected', file },
    }));

    setPhotos((current) => [...current, ...added]);
    added.forEach((photo) => void uploadPhoto(photo));
  };

  const removePhoto = (id: string) =>
    setPhotos((current) => current.filter((photo) => photo.id !== id));

  const generate = async () => {
    setGeneration({ status: 'requesting' });

    const result = await requestPosterGeneration(campaignId, {
      requestId: crypto.randomUUID(),
      foodImageKeys: foodKeys,
      venueImageKeys: venueKeys,
      prompt: prompt.trim() || null,
    });

    if (!result.ok) {
      setGeneration({
        status: 'failed',
        message:
          result.message ??
          '포스터를 만들지 못했어요. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }

    savePendingPosterGeneration(campaignId, result.data.generationId);
    setGeneration({
      status: 'running',
      generationId: result.data.generationId,
    });
  };

  return (
    <div className="flex flex-col gap-8 px-page">
      <FieldGroup
        description={`1장에서 ${POSTER_PHOTO_RULES.maxFoodCount}장까지 올려 주세요. 사진을 바탕으로 포스터 이미지를 새로 만들어요.`}
        legend="음식 사진"
      >
        <PhotoPicker
          disabled={isGenerating}
          label="음식 사진"
          maxCount={POSTER_PHOTO_RULES.maxFoodCount}
          onAdd={(files) => addPhotos('food', files)}
          onRemove={removePhoto}
          onRetry={(photo) => void uploadPhoto(photo)}
          photos={foodPhotos}
        />
      </FieldGroup>

      <FieldGroup
        description={`1장에서 ${POSTER_PHOTO_RULES.maxVenueCount}장까지 올려 주세요.`}
        legend="매장 사진"
      >
        <PhotoPicker
          disabled={isGenerating}
          label="매장 사진"
          maxCount={POSTER_PHOTO_RULES.maxVenueCount}
          onAdd={(files) => addPhotos('venue', files)}
          onRemove={removePhoto}
          onRetry={(photo) => void uploadPhoto(photo)}
          photos={venuePhotos}
        />
      </FieldGroup>

      <FieldGroup
        description="가게명, 할인, 시간은 쿠폰 조건으로 자동으로 들어가요."
        legend="원하는 분위기 (선택)"
      >
        <PromptField
          disabled={isGenerating}
          onChange={setPrompt}
          value={prompt}
        />
      </FieldGroup>

      <section className="flex flex-col gap-2">
        <Button
          disabled={!canGenerate}
          isLoading={isGenerating}
          onClick={() => void generate()}
          type="button"
          variant={poster ? 'secondary' : 'primary'}
        >
          {poster ? '포스터 다시 만들기' : '포스터 만들기'}
        </Button>
        {isGenerating && (
          <p
            aria-live="polite"
            className="text-center text-caption-mobile break-keep text-text-secondary"
          >
            포스터를 만들고 있어요. 1분 정도 걸려요. 다른 단계로 가도 계속
            만들어요.
          </p>
        )}
        {generation.status === 'failed' && (
          <p
            className="text-center text-caption-mobile break-keep text-status-danger-fg"
            role="alert"
          >
            {generation.message}
          </p>
        )}
        {poster && !isGenerating && photos.length === 0 && (
          <p className="text-center text-caption-mobile break-keep text-text-secondary">
            다시 만들려면 사진을 다시 골라 주세요.
          </p>
        )}
      </section>

      {poster ? (
        <PosterEditor
          baseDiscountText={toPosterDiscountText(coupon, store.menus)}
          periodText={toPosterPeriod(coupon)}
          poster={poster}
          setPoster={setPoster}
          storeName={store.name}
        />
      ) : (
        <p className="-mt-4 rounded-xl border border-dashed border-border-subtle px-4 py-8 text-center text-body-sm-mobile break-keep text-text-secondary">
          포스터를 만들면 여기에 미리보기가 나와요
        </p>
      )}
    </div>
  );
};

interface PosterEditorProps {
  poster: CampaignPoster;
  setPoster: ReturnType<typeof useCampaignForm>['setPoster'];
  storeName: string;
  // 지금 쿠폰 조건으로 만든 할인 기본 문구와 시간. 포스터를 만든 뒤 쿠폰 조건이 바뀌었는지 견준다
  baseDiscountText: string;
  periodText: string;
}

// 만든 포스터의 미리보기와 문구 편집. 고친 문구는 서버가 만든 HTML 위에 채워 바로 보여준다
const PosterEditor = ({
  baseDiscountText,
  periodText,
  poster,
  setPoster,
  storeName,
}: PosterEditorProps) => {
  const { slots } = poster;
  const textValues: PosterTextValues = poster.text ?? toPosterTextValues(slots);
  const previewSlots: PosterSlotValues = {
    eventName: textValues.eventName.trim(),
    discountText: joinDiscountText(
      slots.discount.baseText,
      textValues.discountSuffix.trim(),
    ),
    period: slots.period.text,
    imageUrl: null,
    eventNameFontSizePx: textValues.eventNameFontSizePx,
    discountFontSizePx: textValues.discountFontSizePx,
  };
  // 포스터를 만든 뒤 쿠폰 조건을 고치면 포스터의 할인과 시간 글자가 옛 값으로 남는다
  const isCouponChanged =
    slots.discount.baseText !== baseDiscountText ||
    slots.period.text !== periodText;

  const updateText = (patch: Partial<PosterTextValues>) =>
    setPoster((prev) => prev && { ...prev, text: { ...textValues, ...patch } });

  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="sr-only">포스터 미리보기</h3>
        <div className="overflow-hidden rounded-xl border border-border-subtle shadow-[0_4px_16px_rgba(36,36,36,0.08)]">
          <PosterPreview html={poster.html} markEditable slots={previewSlots} />
        </div>
        <p className="flex gap-1 text-caption-mobile break-keep text-text-secondary">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          점선 칸의 글은 아래에서 바꿀 수 있어요. 시간은 쿠폰 사용 시간이
          들어가요.
        </p>
        {isCouponChanged && (
          <p
            className="flex gap-1 text-caption-mobile break-keep text-status-warning-fg"
            role="status"
          >
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0"
            />
            쿠폰 조건이 바뀌어 포스터의 할인이나 시간 글자가 지금 조건과 달라요.
          </p>
        )}
      </section>

      <PosterTextFields
        baseDiscountText={slots.discount.baseText}
        onChange={updateText}
        periodText={slots.period.text}
        storeName={toPosterTextInput(
          storeName,
          POSTER_TEXT_RULES.eventName.maxLength,
        )}
        value={textValues}
      />
    </>
  );
};
