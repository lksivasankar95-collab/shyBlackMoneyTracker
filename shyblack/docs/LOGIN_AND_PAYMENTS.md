# Login and payments

The app talks to one Cloud Function, `expenseBilling`, in the ShyBlack Firebase project. Its code is in the ride app repository (`functions/src/core/expense.ts`), because both apps share that deployment and one Razorpay account. Trial, price, admin and paid-until are decided there only. The Razorpay keys stay in that project's Secret Manager.

1. Firebase console, project settings: add an Android app with the package name `com.shyblack.finance` and the SHA-1 and SHA-256 of every key the app is signed with.
2. Authentication, Sign-in method: Google must be on.
3. Download `google-services.json` into `android/app/`, and put its `current_key` in `src/config/account.js`. While that is empty, login and payments are off.
4. Deploy only this function: `firebase deploy --only functions:expenseBilling`.

The ₹99 and ₹999 Razorpay plans are made by the server at the first checkout, once in test and once in live mode. Razorpay must have Subscriptions with UPI autopay turned on for the account.

## Admin

Everyone who signs in is a normal user and pays for real. To make someone an admin (Razorpay test payments), let them sign in once. Then in the Firebase console open Firestore, `expenseAccounts`, find the document with their `email`, and set `isAdmin` to `true`.
