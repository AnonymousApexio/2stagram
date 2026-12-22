import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  profileFormSchema,
  updateProfile,
  type OwnProfile,
  type ProfileForm,
} from '../services/profile-service';
import { ApiError } from '../services/api-client';

function fields(profile: OwnProfile): ProfileForm {
  return {
    bio: profile.bio ?? '',
    postVisibility: profile.postVisibility,
    groupInvitePolicy: profile.groupInvitePolicy,
  };
}

function changes(input: ProfileForm, original: Partial<ProfileForm>) {
  return {
    ...(input.bio !== original.bio && { bio: input.bio || null }),
    ...(input.postVisibility !== original.postVisibility && {
      postVisibility: input.postVisibility,
    }),
    ...(input.groupInvitePolicy !== original.groupInvitePolicy && {
      groupInvitePolicy: input.groupInvitePolicy,
    }),
  };
}

/** Keeps a stable form baseline until the server confirms the update.
 * @param owner - Profile verified against the current session.
 * @returns Form bindings, feedback and submission state.
 */
export function useProfileEditor(owner: OwnProfile) {
  const client = useQueryClient();
  const form = useForm<ProfileForm>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: fields(owner),
  });
  const { defaultValues, isSubmitting, isDirty } = form.formState;
  const save = useMutation({
    mutationFn: updateProfile,
    onSuccess: async (updated) => {
      const key = ['own-profile', owner.id];
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, updated);
      await client.cancelQueries({ queryKey: ['publication-settings'] });
      client.setQueryData(['publication-settings'], {
        postVisibility: updated.postVisibility,
      });
      form.reset(fields(updated));
      await client.invalidateQueries({
        queryKey: ['profile', owner.username.toLowerCase()],
      });
    },
  });
  const submit = form.handleSubmit(async (input) => {
    const patch = changes(input, defaultValues ?? {});
    if (!Object.keys(patch).length) {
      form.reset(input);
      return;
    }
    await save.mutateAsync(patch).catch(() => undefined);
  });
  const isInvalid = save.error instanceof ApiError && save.error.status === 400;
  return {
    form,
    submit,
    isBusy: isSubmitting || save.isPending,
    isDirty,
    saved: save.isSuccess && !isDirty,
    error:
      save.isError &&
      (isInvalid
        ? 'Vérifiez votre bio et vos préférences.'
        : 'Enregistrement impossible. Réessayez.'),
  };
}
