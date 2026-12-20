import LoginContent from "@/components/auth/LoginContent";
import PageLayout from "@/components/PageLayout";

const LoginPage = () => (
  <PageLayout title="Login" userButton={false}>
    <LoginContent />
  </PageLayout>
);

export default LoginPage;
