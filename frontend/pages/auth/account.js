import AccountContent from "@/components/auth/AccountContent";
import PageLayout from "@/components/PageLayout";

const AccountPage = () => (
  <PageLayout requireUser title="Account">
    {() => <AccountContent />}
  </PageLayout>
);

export default AccountPage;
