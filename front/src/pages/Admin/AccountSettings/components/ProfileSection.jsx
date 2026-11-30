import { useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, Mail, Phone, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import SectionLabel from "../../../../components/SectionLabel";
import { useAdminAuthStore } from "../../../../store/authStore";
import { useGetMe, useUpdateProfile } from "../../../../services/requests/account";
import {
  PHONE_MAX_LENGTH,
  PHONE_PLACEHOLDER,
  formatPhoneOnChange,
  zPhone,
} from "../../../../utils/phoneFormat";

/** The profile fields Account Settings keeps from `/auth/me` or a save (BUG-014). */
const profileFields = (user) => {
  const fields = {};
  for (const key of ["firstName", "lastName", "phone", "roleName", "companyName", "companyStatus"]) {
    if (user[key] !== undefined) fields[key] = user[key];
  }
  return fields;
};

const schema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(50, "At most 50 characters"),
  lastName: z.string().trim().min(1, "Last name is required").max(50, "At most 50 characters"),
  email: z.string(),
  phone: zPhone,
});

const req = <span style={{ color: "var(--color-error)" }}>*</span>;

const ProfileSection = () => {
  const userData = useAdminAuthStore((s) => s.userData);
  const setUserData = useAdminAuthStore((s) => s.setUserData);

  const { mutate, isPending } = useUpdateProfile();
  // BUG-014: load what's saved (the phone isn't in the login reply), merged into the
  // signed-in user's data so the form below fills from it
  const { data: meData } = useGetMe();
  useEffect(() => {
    const me = meData?.data?.user;
    // Only the profile fields the login reply lacks. Never `mustChangePassword`: a cached
    // reply from before a password change would lock every page again (BUG-014, round 2).
    // imageUrl is a signed, expiring link — never kept in the persisted store.
    if (me) {
      setUserData({ ...useAdminAuthStore.getState().userData, ...profileFields(me) });
    }
  }, [meData, setUserData]);

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { firstName: "", lastName: "", email: "", phone: "" },
  });
  const {
    formState: { isDirty },
  } = form;

  useEffect(() => {
    if (userData) {
      form.reset({
        firstName: userData.firstName ?? "",
        lastName: userData.lastName ?? "",
        email: userData.email ?? "",
        phone: userData.phone ?? "",
      });
    }
  }, [userData, form]);

  const onSubmit = (values) => {
    mutate(
      {
        firstName: values.firstName,
        lastName: values.lastName,
        phone: values.phone || null,
      },
      {
        onSuccess: (response) => {
          const updated = response?.data?.user;
          // BUG-014: merge, so the role and company in the account menu stay
          if (updated) {
            setUserData({ ...useAdminAuthStore.getState().userData, ...profileFields(updated) });
          }
          toast.success("Profile updated successfully");
          form.reset(values); // new baseline
        },
        onError: (error) =>
          toast.error(
            error.response?.data?.message || "Failed to update profile",
          ),
      },
    );
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} autoComplete="off">
        {/* Personal details */}
        <SectionLabel>Personal details</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4 items-start">
          <FormField
            control={form.control}
            name="firstName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>First name {req}</FormLabel>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--color-text-muted)" }}
                  />
                  <FormControl>
                    <Input placeholder="e.g., Juan" className="h-10 pl-9" {...field} />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="lastName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Last name {req}</FormLabel>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--color-text-muted)" }}
                  />
                  <FormControl>
                    <Input
                      placeholder="e.g., Dela Cruz"
                      className="h-10 pl-9"
                      {...field}
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Contact */}
        <div className="mt-7">
          <SectionLabel>Contact</SectionLabel>
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem className="mb-5">
                <FormLabel>Email address {req}</FormLabel>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--color-text-muted)" }}
                  />
                  <FormControl>
                    <Input
                      placeholder="juan@example.com"
                      className="h-10 pl-9"
                      disabled
                      {...field}
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Phone number</FormLabel>
                <div className="relative">
                  <Phone
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                    style={{ color: "var(--color-text-muted)" }}
                  />
                  <FormControl>
                    <Input
                      placeholder={PHONE_PLACEHOLDER}
                      className="h-10 pl-9"
                      maxLength={PHONE_MAX_LENGTH}
                      {...field}
                      onChange={(e) =>
                        field.onChange(formatPhoneOnChange(e.target.value))
                      }
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Footer */}
        <div
          className="mt-7 pt-5 flex justify-end"
          style={{ borderTop: "1px solid var(--color-line)" }}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  type="submit"
                  size="lg"
                  disabled={!isDirty || isPending}
                >
                  {isPending && <Loader2 className="animate-spin" />}
                  Save Changes
                </Button>
              </span>
            </TooltipTrigger>
            {!isDirty && (
              <TooltipContent>No changes to save yet</TooltipContent>
            )}
          </Tooltip>
        </div>
      </form>
    </Form>
  );
};

export default ProfileSection;
