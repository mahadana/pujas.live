import PageLayout from "@/components/PageLayout";
import ResetPasswordContent from "@/components/auth/ResetPasswordContent";

const ResetPasswordPage = () => (
  <PageLayout title="Reset Password" userButton={false}>
    <ResetPasswordContent />
  </PageLayout>
);

export default ResetPasswordPage;
